import { Fragment } from 'react';
import { money, num, useDesk, type Category, type Channel } from '../api.ts';
import { channelLine, Dot, Empty, Panel } from '../ui.tsx';

export const CATEGORY: Record<Category, { name: string; what: string }> = {
  memes: { name: 'Memes & formats', what: 'Original viral formats, reviewed in Format Lab' },
  screen: { name: 'Screen commentary', what: 'Original commentary on authorized film/TV excerpts, reviewed in Format Lab' },
  trends: { name: 'Trends', what: 'Original videos on topics that are rising' },
  long: { name: 'Long videos', what: 'Nine minutes on a topic that won as a Short' },
  clips: { name: 'Streamer clips', what: 'Key moments from streams you may use' },
  campaigns: { name: 'Paid campaigns', what: 'Whop and other sites, from footage they supply' },
};
const KEYS = Object.keys(CATEGORY) as Category[];

function Row({ c }: { c: Channel }) {
  const { act } = useDesk(), last = Math.max(...c.categories.map((k) => KEYS.indexOf(k)));
  const flip = (k: Category) => act(`channels/${c.id}`, { categories: c.categories.includes(k) ? c.categories.filter((x) => x !== k) : [...c.categories, k] }, c.categories.includes(k) ? `${c.name} no longer makes ${CATEGORY[k].name.toLowerCase()}` : `${c.name} now makes ${CATEGORY[k].name.toLowerCase()}`);
  return <tr style={{ ['--cord' as string]: `var(--ch${c.color})` }}>
    <th scope="row"><span><Dot color={c.color} />{c.name}</span><small>{c.categories.length ? channelLine(c) : 'Not connected, so it posts nothing'}</small></th>
    {KEYS.map((k, i) => <td key={k} className={i <= last ? (i === last ? 'cord end' : 'cord') : ''}>
      <button className="jack" role="switch" aria-checked={c.categories.includes(k)} aria-label={`${c.name}: ${CATEGORY[k].name}`} onClick={() => void flip(k)}><i /></button></td>)}
  </tr>;
}

export function Categories() {
  const { s } = useDesk(), mixed = s.channels.filter((c) => c.categories.includes('clips') && c.categories.includes('trends')), clipsOnly = s.channels.filter((c) => c.categories.includes('clips'));
  return <>
    <header className="top"><h1>Categories</h1><p>Plug a channel into what it should make. Original stories and campaigns can be scheduled here. Memes, screen commentary and new streamer previews use Format Lab for explicit destination selection.</p></header>
    {s.channels.length ? <Panel className="bay-panel"><div className="scroll"><table className="bay">
      <thead><tr><td />{KEYS.map((k) => <th key={k} scope="col">{CATEGORY[k].name}<small>{CATEGORY[k].what}</small></th>)}</tr></thead>
      <tbody>{s.channels.map((c) => <Row key={c.id} c={c} />)}</tbody>
      <tfoot><tr><th scope="row">Last 30 days</th>{KEYS.map((k) => { const r = s.categories.find((x) => x.key === k)!; return <td key={k}><dl>
        {[['Posts', num(r.posts)], ['Views', num(r.views)], ['Ads', money(r.ads)], ['Campaign pay', money(r.paid)], ['Per 1,000 views', r.views ? `$${r.perThousand.toFixed(2)}` : '']].map(([a, b]) => <Fragment key={a}><dt>{a}</dt><dd>{b || 'None yet'}</dd></Fragment>)}</dl></td>; })}</tr></tfoot>
    </table></div></Panel> : <Panel><Empty>No channels yet. <a href="#channels">Add your lab channel</a> first.</Empty></Panel>}
    {clipsOnly.length > 0 && <p className="notice"><b>Clip channels are often refused ads.</b> YouTube can turn down channels built on other people's footage, even with permission. Expect their money to come from paid campaigns.{mixed.length > 0 && ` ${mixed.map((c) => c.name).join(' and ')} ${mixed.length > 1 ? 'mix' : 'mixes'} clips with trends, which can put the whole channel's ads at risk.`}</p>}
    <Panel title="How channels share the work"><ul className="playbook"><li>A channel with several categories posts at most one paid video in three.</li><li>Long videos come out about once a week per channel, and only on topics that already did well.</li><li>Each rendered stream moment is reserved across accounts. Repeats across channels are what YouTube treats as spam.</li><li>Clips are only cut from streamers you have marked as allowed.</li></ul></Panel>
  </>;
}
