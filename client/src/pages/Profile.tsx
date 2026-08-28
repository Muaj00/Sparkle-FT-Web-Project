import { FormEvent, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, CheckCircle2, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../store';

export function Profile() {
  const qc = useQueryClient();
  const { token, setAuth } = useAuth();
  const { data: player, isLoading } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me').then(r => r.data) });
  const [form, setForm] = useState<any>({});
  const [message, setMessage] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);

  useEffect(() => {
    if (player) setForm({
      name: player.name || '', phone: player.phone || '', gender: player.gender || '', bloodGroup: player.bloodGroup || '', occupation: player.occupation || '',
      position: player.profile?.position || '', strongFoot: player.profile?.strongFoot || 'Right', bio: player.profile?.bio || '', jerseyNumberPref: player.profile?.jerseyNumberPref || '',
    });
  }, [player]);

  async function save(e: FormEvent) {
    e.preventDefault();
    const { data } = await api.patch('/me', form);
    if (token) setAuth(token, data);
    qc.setQueryData(['me'], data);
    setMessage('Profile saved successfully');
  }

  async function photo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoBusy(true);
    const body = new FormData(); body.append('photo', file);
    try { await api.post('/me/photo', body); await qc.invalidateQueries({ queryKey: ['me'] }); setMessage('Profile photo updated'); }
    finally { setPhotoBusy(false); }
  }

  if (isLoading) return <div className="empty">Loading your player profile...</div>;
  return <>
    <div className="title"><div><p className="eyebrow">MY PLAYER SPACE</p><h1>Edit profile</h1></div><span className="status"><i/> Approved player</span></div>
    <div className="profile-layout">
      <aside className="profile-card">
        <label className="photo-editor">
          {player?.profile?.photoUrl ? <img src={player.profile.photoUrl} alt={player.name}/> : <span>{player?.name?.slice(0, 2).toUpperCase()}</span>}
          <b><Camera size={17}/>{photoBusy ? 'Uploading...' : 'Change photo'}</b>
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={photo} disabled={photoBusy}/>
        </label>
        <h2>{player?.name}</h2><p>{player?.profile?.position || 'Position not set'} · #{player?.profile?.jerseyNumberPref || '--'}</p>
        <div className="profile-score"><strong>{player?.stats?.rating || 70}</strong><span>OVERALL RATING</span></div>
        <small><ShieldCheck size={15}/> Career statistics are managed by admin or moderator.</small>
      </aside>
      <form className="panel profile-form" onSubmit={save}>
        <div className="section-label">Personal details</div>
        <label>Full name<input value={form.name || ''} onChange={e => setForm({ ...form, name: e.target.value })} required/></label>
        <label>Phone<input value={form.phone || ''} onChange={e => setForm({ ...form, phone: e.target.value })} required/></label>
        <label>Gender<select value={form.gender || ''} onChange={e => setForm({ ...form, gender: e.target.value })}><option value="">Select</option><option>Male</option><option>Female</option><option>Other</option></select></label>
        <label>Blood group<input value={form.bloodGroup || ''} onChange={e => setForm({ ...form, bloodGroup: e.target.value })}/></label>
        <label className="wide">Occupation<input value={form.occupation || ''} onChange={e => setForm({ ...form, occupation: e.target.value })}/></label>
        <div className="section-label">Football identity</div>
        <label>Position<select value={form.position || ''} onChange={e => setForm({ ...form, position: e.target.value })}><option>Goalkeeper</option><option>Defender</option><option>Midfielder</option><option>Forward</option></select></label>
        <label>Strong foot<select value={form.strongFoot || 'Right'} onChange={e => setForm({ ...form, strongFoot: e.target.value })}><option>Right</option><option>Left</option><option>Both</option></select></label>
        <label>Preferred jersey number<input type="number" min="1" max="99" value={form.jerseyNumberPref || ''} onChange={e => setForm({ ...form, jerseyNumberPref: e.target.value })}/></label>
        <label className="wide">Player bio<textarea rows={5} value={form.bio || ''} onChange={e => setForm({ ...form, bio: e.target.value })} placeholder="Tell the squad about your playing style..."/></label>
        <div className="form-footer">{message && <span><CheckCircle2 size={16}/>{message}</span>}<button className="primary">Save profile</button></div>
      </form>
    </div>
  </>;
}
