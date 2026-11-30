#!/usr/bin/env python3
"""Seed Launch & Own Academy course into a LearnHouse instance.

Reads academy/course/course.json + lesson markdown. Creates (or refreshes) one
public course with four chapters and per-lesson activities:
  - TipTap dynamic page (objective / steps / practice / checklist)
  - YouTube external video when youtube_id is set
  - Short-answer assignment for the practical exercise

Usage:
  ACADEMY_BASE_URL=https://academy.360web.cloud \\
  ACADEMY_ADMIN_EMAIL=admin@360web.cloud \\
  ACADEMY_ADMIN_PASSWORD='…' \\
  python3 academy/scripts/seed-course.py

Optional:
  ACADEMY_ORG_ID=1
  ACADEMY_PUBLISH_AI=0   # keep L16–L19 unpublished (default)
  ACADEMY_REPLACE=1      # delete existing course with same name first
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
COURSE_DIR = ROOT / "course"
COURSE_JSON = COURSE_DIR / "course.json"


def env(name: str, default: str | None = None) -> str:
    value = os.environ.get(name, default)
    if value is None or value == "":
        raise SystemExit(f"Missing required env: {name}")
    return value


class Client:
    def __init__(self, base: str, token: str):
        self.base = base.rstrip("/")
        self.token = token

    def request(self, method: str, path: str, *, data=None, form=None, headers=None):
        url = self.base + path
        hdrs = {"Authorization": f"Bearer {self.token}"}
        body = None
        if form is not None:
            boundary = "----AcademySeedBoundary7f3a"
            chunks = []
            for key, value in form.items():
                chunks.append(f"--{boundary}\r\n".encode())
                if isinstance(value, tuple):
                    filename, content, content_type = value
                    chunks.append(
                        (
                            f'Content-Disposition: form-data; name="{key}"; '
                            f'filename="{filename}"\r\n'
                            f"Content-Type: {content_type}\r\n\r\n"
                        ).encode()
                    )
                    chunks.append(content if isinstance(content, bytes) else content.encode())
                    chunks.append(b"\r\n")
                else:
                    chunks.append(
                        f'Content-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode()
                    )
            chunks.append(f"--{boundary}--\r\n".encode())
            body = b"".join(chunks)
            hdrs["Content-Type"] = f"multipart/form-data; boundary={boundary}"
        elif data is not None:
            body = json.dumps(data).encode()
            hdrs["Content-Type"] = "application/json"
        if headers:
            hdrs.update(headers)
        req = urllib.request.Request(url, data=body, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                raw = resp.read()
                if not raw:
                    return None
                return json.loads(raw.decode())
        except urllib.error.HTTPError as err:
            detail = err.read().decode(errors="replace")
            raise SystemExit(f"{method} {path} -> {err.code}: {detail[:800]}") from err


def login(base: str, email: str, password: str) -> str:
    body = urllib.parse.urlencode({"username": email, "password": password}).encode()
    req = urllib.request.Request(
        base.rstrip("/") + "/api/v1/auth/login",
        data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        payload = json.loads(resp.read().decode())
    return payload["tokens"]["access_token"]


def text_node(text: str) -> dict:
    return {"type": "text", "text": text}


def paragraph(text: str) -> dict:
    return {"type": "paragraph", "content": [text_node(text)] if text else []}


def heading(level: int, text: str) -> dict:
    return {"type": "heading", "attrs": {"level": level}, "content": [text_node(text)]}


def bullet_list(items: list[str]) -> dict:
    return {
        "type": "bulletList",
        "content": [
            {
                "type": "listItem",
                "content": [paragraph(item)],
            }
            for item in items
        ],
    }


def task_list(items: list[tuple[bool, str]]) -> dict:
    return {
        "type": "taskList",
        "content": [
            {
                "type": "taskItem",
                "attrs": {"checked": checked},
                "content": [paragraph(label)],
            }
            for checked, label in items
        ],
    }


def markdown_to_tiptap(md: str) -> dict:
    """Minimal markdown → TipTap converter for our generated lesson pages."""
    nodes: list[dict] = []
    lines = md.splitlines()
    i = 0
    bullets: list[str] = []
    tasks: list[tuple[bool, str]] = []

    def flush_bullets():
        nonlocal bullets
        if bullets:
            nodes.append(bullet_list(bullets))
            bullets = []

    def flush_tasks():
        nonlocal tasks
        if tasks:
            nodes.append(task_list(tasks))
            tasks = []

    def flush_lists():
        flush_bullets()
        flush_tasks()

    while i < len(lines):
        line = lines[i]
        if line.startswith("# "):
            flush_lists()
            nodes.append(heading(1, line[2:].strip()))
        elif line.startswith("## "):
            flush_lists()
            nodes.append(heading(2, line[3:].strip()))
        elif line.startswith("### "):
            flush_lists()
            nodes.append(heading(3, line[4:].strip()))
        elif line.startswith("- ☐ "):
            flush_tasks()
            bullets.append(line[2:].strip())
        elif line.startswith("- [ ] "):
            flush_bullets()
            tasks.append((False, line[6:].strip()))
        elif line.startswith("- [x] ") or line.startswith("- [X] "):
            flush_bullets()
            tasks.append((True, line[6:].strip()))
        elif line.startswith("- "):
            flush_tasks()
            bullets.append(line[2:].strip())
        elif line.strip() == "":
            flush_lists()
        else:
            flush_lists()
            text = line.replace("**", "")
            nodes.append(paragraph(text))
        i += 1
    flush_lists()
    if not nodes:
        nodes.append(paragraph(""))
    return {"type": "doc", "content": nodes}


def main() -> None:
    base = env("ACADEMY_BASE_URL", "https://academy.360web.cloud")
    email = env("ACADEMY_ADMIN_EMAIL", "admin@360web.cloud")
    password = env("ACADEMY_ADMIN_PASSWORD")
    org_id = int(env("ACADEMY_ORG_ID", "1"))
    publish_ai = env("ACADEMY_PUBLISH_AI", "0") == "1"
    replace = env("ACADEMY_REPLACE", "1") == "1"

    course = json.loads(COURSE_JSON.read_text())
    lessons_by_id = {lesson["id"]: lesson for lesson in course["lessons"]}

    token = login(base, email, password)
    client = Client(base, token)

    if replace:
        slug = course.get("org_slug") or "launch-and-own"
        existing = client.request(
            "GET", f"/api/v1/courses/org_slug/{slug}/page/1/limit/50"
        )
        items = existing if isinstance(existing, list) else []
        for item in items:
            if item.get("name") == course["name"]:
                uuid = item.get("course_uuid")
                if uuid:
                    client.request("DELETE", f"/api/v1/courses/{uuid}")
                    print(f"Deleted existing course {uuid}")

    created = client.request(
        "POST",
        f"/api/v1/courses/?org_id={org_id}",
        form={
            "name": course["name"],
            "description": course["description"],
            "about": course["about"],
            "public": "true" if course.get("public") else "false",
            "learnings": json.dumps(course.get("learnings") or []),
            "tags": json.dumps(course.get("tags") or []),
        },
    )
    course_id = created["id"]
    course_uuid = created["course_uuid"]
    print(f"Created course id={course_id} uuid={course_uuid}")

    for chapter in course["chapters"]:
        ch = client.request(
            "POST",
            "/api/v1/chapters/",
            data={
                "name": chapter["name"],
                "description": chapter["description"],
                "course_id": course_id,
                "org_id": org_id,
                "lock_type": "public",
            },
        )
        chapter_id = ch["id"]
        print(f"  Chapter {chapter['name']} id={chapter_id}")

        for lesson_id in chapter["lessons"]:
            lesson = lessons_by_id[lesson_id]
            md_path = COURSE_DIR / lesson["markdown_file"]
            md = md_path.read_text()
            published = bool(lesson.get("published_default"))
            if lesson.get("release_gate") == "AI release required" and not publish_ai:
                published = False

            page = client.request(
                "POST",
                "/api/v1/activities/",
                data={
                    "name": f"{lesson_id} overview — {lesson['title']}",
                    "chapter_id": chapter_id,
                    "activity_type": "TYPE_DYNAMIC",
                    "activity_sub_type": "SUBTYPE_DYNAMIC_PAGE",
                    "content": markdown_to_tiptap(md),
                    "details": {},
                    "published": published,
                    "lock_type": "public",
                },
            )
            print(f"    Page {lesson_id} activity={page['id']} published={published}")

            if lesson.get("youtube_id"):
                client.request(
                    "POST",
                    "/api/v1/activities/external_video",
                    data={
                        "name": f"{lesson_id} video",
                        "uri": f"https://www.youtube.com/watch?v={lesson['youtube_id']}",
                        "type": "youtube",
                        "chapter_id": str(chapter_id),
                        "details": json.dumps(
                            {"startTime": 0, "endTime": None, "autoplay": False, "muted": False}
                        ),
                    },
                )
                print(f"    Video {lesson_id} attached")

            # Practical exercise as short-answer assignment
            act = client.request(
                "POST",
                "/api/v1/activities/",
                data={
                    "name": f"{lesson_id} practice",
                    "chapter_id": chapter_id,
                    "activity_type": "TYPE_ASSIGNMENT",
                    "activity_sub_type": "SUBTYPE_ASSIGNMENT_ANY",
                    "content": {},
                    "published": published,
                    "lock_type": "public",
                },
            )
            assignment = client.request(
                "POST",
                "/api/v1/assignments/",
                data={
                    "title": f"{lesson_id} practice",
                    "description": lesson["practice"],
                    "grading_type": "PASS_FAIL",
                    "published": published,
                    "org_id": org_id,
                    "course_id": course_id,
                    "chapter_id": chapter_id,
                    "activity_id": act["id"],
                },
            )
            client.request(
                "POST",
                f"/api/v1/assignments/{assignment['assignment_uuid']}/tasks",
                data={
                    "title": "Mark the practical exercise complete",
                    "description": (
                        f"{lesson['practice']}\n\n"
                        "Reply with what you verified (accounts, URL, or checklist item)."
                    ),
                    "hint": "Use your own accounts — do not share agency credentials.",
                    "assignment_type": "SHORT_ANSWER",
                    "contents": {},
                    "max_grade_value": 100,
                },
            )
            print(f"    Practice {lesson_id} assignment={assignment.get('assignment_uuid')}")

    client.request(
        "PUT",
        f"/api/v1/courses/{course_uuid}",
        data={
            "name": course["name"],
            "description": course["description"],
            "about": course["about"],
            "learnings": json.dumps(course.get("learnings") or []),
            "tags": json.dumps(course.get("tags") or []),
            "public": True,
            "published": True,
        },
    )
    print("Course marked published/public")

    print(f"\nDone. Open {base}/course/{course_uuid}")
    print(f"Org course list: {base}/dash/courses")


if __name__ == "__main__":
    main()
