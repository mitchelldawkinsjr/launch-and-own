/** Signed-in Home for an owner with a launched site (Stitch "Launch & Own Dashboard Redesign").
 * Only launch records back it: no visitor, message or chat numbers until those have a data source. */
import {escape} from './ui.mjs';
import {toolkitAssistantCta} from './assistant-setup.mjs';

export const DASHBOARD_CSS=`
.db-head{display:flex;flex-wrap:wrap;gap:12px 20px;align-items:center;justify-content:space-between;margin-bottom:20px}
.db-head h1{margin:0}.db-head .muted{margin:4px 0 0}.db-head .tk-actions{margin:0}
.db-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:20px;margin-bottom:24px}
.db-preview{display:block;width:100%;height:360px;border:1px solid var(--line);border-radius:var(--r-lg);background:#fff;margin-bottom:20px}
.db-list{list-style:none;margin:0;padding:0}
.db-list li{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-top:1px solid var(--line)}
.db-list li:first-child{border-top:0}
.db-list time{color:var(--muted);font-size:.84rem;white-space:nowrap}
`;

export const editPath=site=>'/imported-edit?id='+encodeURIComponent(site.id);

const day=seconds=>new Date(seconds*1000).toISOString().slice(0,10);

/** jobs: listOwnedJobs rows for this owner, newest first. Returns '' until one is live. */
export function dashboardMarkup(jobs,env){
  const site=jobs.find(job=>job.display_status==='live');
  if(!site)return '';
  const url='https://esp-'+site.site_slug+'-site.pages.dev/';
  const id=encodeURIComponent(site.id);
  const edit=editPath(site);
  const assistant=toolkitAssistantCta({jobId:site.id,verified:true,env,escape});
  const recent=jobs.slice(0,3).map(job=>
    `<li><span><strong>${escape(job.customer_name)}</strong><br><span class="muted">${escape(job.display_status)}</span></span><time datetime="${day(job.updated_at)}">${day(job.updated_at)}</time></li>`).join('');
  return `<div class="db-head"><div><h1 class="page-title">${escape(site.customer_name)} <span class="pill">Verified live</span></h1>`+
    `<p class="muted"><a href="${escape(url)}">${escape(url)}</a> · launch record updated ${day(site.updated_at)}</p></div>`+
    `<p class="tk-actions"><a class="btn btn-secondary" href="${escape(url)}">View live site</a> `+
    `<a class="btn" href="${edit}">Edit my website</a></p></div>`+
    `<iframe class="db-preview" title="Preview of your live site" src="${escape(url)}" sandbox loading="lazy"></iframe>`+
    `<div class="db-grid">${assistant?`<section class="card" aria-labelledby="db-assistant"><h2 id="db-assistant">Add your website assistant</h2>${assistant}</section>`:''}`+
    `<section class="card" aria-labelledby="db-more"><h2 id="db-more">Manage this site</h2><p><a href="/form-messages?id=${id}">Contact form messages</a></p><p><a href="/site-options?id=${id}">Optional features</a></p><p><a href="/toolkit">Website toolkit</a></p></section>`+
    `<section class="card" aria-labelledby="db-recent"><h2 id="db-recent">Recent launches</h2><ul class="db-list">${recent}</ul><p><a href="/history">View all launches</a></p></section></div>`;
}
