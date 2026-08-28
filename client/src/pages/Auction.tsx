import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Gavel, Plus, Radio, ShieldCheck, Trophy, Users } from 'lucide-react';
import { io } from 'socket.io-client';
import { api } from '../api';
import { useAuth } from '../store';

export function Auction() {
  const user = useAuth(s => s.user);
  const qc = useQueryClient();
  const { data: sessions = [] } = useQuery({ queryKey: ['auctions'], queryFn: () => api.get('/bidding').then(r => r.data) });
  const { data: players = [] } = useQuery({ queryKey: ['players'], queryFn: () => api.get('/players').then(r => r.data) });
  const [selectedId, setSelectedId] = useState('');
  const [bidAmount, setBidAmount] = useState('');
  const [notice, setNotice] = useState('');
  const selected = useMemo(() => sessions.find((s: any) => s.id === selectedId) || sessions[0], [sessions, selectedId]);
  const myEntry = selected?.participants?.find((p: any) => p.userId === user?.id);

  useEffect(() => {
    const socket = io();
    const refresh = () => qc.invalidateQueries({ queryKey: ['auctions'] });
    socket.on('bid:update', refresh); socket.on('auction:changed', refresh);
    return () => { socket.close(); };
  }, [qc]);

  async function bid(lot: any) {
    try { await api.post(`/bidding/lots/${lot.id}/bid`, { amount: Number(bidAmount) }); setBidAmount(''); setNotice('Bid placed successfully'); await qc.invalidateQueries({ queryKey: ['auctions'] }); }
    catch (e: any) { setNotice(e.response?.data?.message || 'Bid could not be placed'); }
  }

  return <>
    <div className="title"><div><p className="eyebrow">VIRTUAL TRANSFER MARKET</p><h1>Player auction</h1></div>{selected && <select className="session-picker" value={selected.id} onChange={e => setSelectedId(e.target.value)}>{sessions.map((s: any) => <option key={s.id} value={s.id}>{s.title}</option>)}</select>}</div>
    {user?.role === 'ADMIN' && <AuctionAdmin session={selected} players={players} refresh={() => qc.invalidateQueries({ queryKey: ['auctions'] })}/>} 
    {!selected ? <div className="empty"><Gavel size={34}/><h3>No auction created yet</h3><p>Admin can create the first auction session.</p></div> : <>
      <section className="auction-summary">
        <div><span className={`live ${selected.status.toLowerCase()}`}><i/> {selected.status}</span><h2>{selected.title}</h2><p>{selected.lots.length} featured players · {selected.teams.length} teams · {selected.participants.length} approved bidders</p></div>
        <div className="team-strip">{selected.teams.map((t: any) => <span key={t.id}><i style={{ background: t.color }}/>{t.name}</span>)}</div>
      </section>
      {myEntry && <div className="bidder-pass"><ShieldCheck/><div><b>You are approved to bid for {myEntry.team.name}</b><small>Your winning players will automatically be assigned to this team.</small></div></div>}
      {notice && <p className="auction-notice">{notice}</p>}
      <div className="lot-grid">{selected.lots.map((lot: any) => {
        const highest = lot.bids?.[0]; const current = highest?.amount || lot.startingPrice;
        return <article className={`lot-card ${lot.status.toLowerCase()}`} key={lot.id}>
          <div className="lot-photo">{lot.player.profile?.photoUrl ? <img src={lot.player.profile.photoUrl}/> : <span>{lot.player.name.slice(0, 2).toUpperCase()}</span>}<b>{lot.player.stats?.rating || 70}</b></div>
          <div className="lot-copy"><span className="pill">{lot.status}</span><h3>{lot.player.name}</h3><p>{lot.player.profile?.position || 'Player'} · #{lot.player.profile?.jerseyNumberPref || '--'}</p>
            <div className="lot-price"><small>{lot.status === 'SOLD' ? 'SOLD FOR' : highest ? 'HIGHEST BID' : 'STARTING PRICE'}</small><strong>৳{Number(lot.finalPrice || current).toLocaleString('en-IN')}</strong></div>
            {lot.status === 'SOLD' && <div className="sold-to"><Trophy size={16}/><span>{lot.wonByTeam ? `${lot.wonByTeam.name} · ${lot.winner?.name}` : 'Unsold'}</span></div>}
            {lot.status === 'ACTIVE' && myEntry?.canBid && <div className="quick-bid"><input type="number" value={bidAmount} onChange={e => setBidAmount(e.target.value)} placeholder={`Min ৳${(Number(current) + 10000).toLocaleString('en-IN')}`}/><button className="primary" onClick={() => bid(lot)}>Bid now</button></div>}
            {lot.status === 'ACTIVE' && !myEntry && <small className="restricted">Only admin-approved bidders can bid.</small>}
          </div>
        </article>;
      })}</div>
      {!selected.lots.length && <div className="empty">Admin has not featured any players in this auction yet.</div>}
    </>}
  </>;
}

function AuctionAdmin({ session, players, refresh }: any) {
  async function createSession(e: FormEvent<HTMLFormElement>) { e.preventDefault(); await api.post('/bidding', Object.fromEntries(new FormData(e.currentTarget))); (e.currentTarget as HTMLFormElement).reset(); refresh(); }
  async function createTeam(e: FormEvent<HTMLFormElement>) { e.preventDefault(); if (!session) return; await api.post(`/bidding/${session.id}/teams`, Object.fromEntries(new FormData(e.currentTarget))); e.currentTarget.reset(); refresh(); }
  async function addLot(e: FormEvent<HTMLFormElement>) { e.preventDefault(); await api.post(`/bidding/${session.id}/lots`, Object.fromEntries(new FormData(e.currentTarget))); e.currentTarget.reset(); refresh(); }
  async function addBidder(e: FormEvent<HTMLFormElement>) { e.preventDefault(); await api.post(`/bidding/${session.id}/participants`, Object.fromEntries(new FormData(e.currentTarget))); e.currentTarget.reset(); refresh(); }
  return <details className="admin-auction panel"><summary><Gavel/> Auction control room <span>Admin only</span></summary>
    <div className="admin-auction-grid">
      <form onSubmit={createSession}><b><Plus size={16}/>New session</b><input name="title" placeholder="Auction title" required/><button>Create</button></form>
      {session && <>
        <form onSubmit={createTeam}><b><Users size={16}/>Add team</b><input name="name" placeholder="Team name" required/><input name="color" type="color" defaultValue="#22c55e"/><button>Add team</button></form>
        <form onSubmit={addLot}><b><Trophy size={16}/>Feature player</b><select name="playerId" required><option value="">Select player</option>{players.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><input name="startingPrice" type="number" min="0" step="10000" placeholder="Starting price" required/><button>Add player</button></form>
        <form onSubmit={addBidder}><b><ShieldCheck size={16}/>Approve bidder</b><select name="userId" required><option value="">Select bidder</option>{players.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><select name="teamId" required><option value="">Assign team</option>{session.teams.map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</select><button>Approve</button></form>
      </>}
    </div>
    {session && <div className="admin-lots">{session.lots.map((lot: any) => <div key={lot.id}><span>{lot.player.name}</span><b>{lot.status}</b>{lot.status !== 'SOLD' && <>{lot.status !== 'ACTIVE' && <button onClick={() => api.patch(`/bidding/lots/${lot.id}/activate`).then(refresh)}><Radio size={14}/>Open bidding</button>}{lot.status === 'ACTIVE' && <button className="danger-btn" onClick={() => api.patch(`/bidding/lots/${lot.id}/close`).then(refresh)}><Gavel size={14}/>Close and sell</button>}</>}</div>)}</div>}
  </details>;
}
