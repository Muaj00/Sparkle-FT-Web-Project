import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { auth, Authed, roles } from './middleware/auth.js';

const db = new PrismaClient();
const app = express();
const server = createServer(app);
const io = new Server(server, { cors: { origin: process.env.CLIENT_URL } });
const root = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = path.resolve(root, '../uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)),
});

app.use(cors({ origin: process.env.CLIENT_URL }));
app.use(express.json());
app.use('/uploads', express.static(uploadDir));
app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.post('/api/auth/register', async (req, res) => {
  try {
    const { name, email, phone, password, gender, bloodGroup, position, occupation } = req.body;
    if (!name || !email || !phone || !password) return res.status(400).json({ message: 'Required fields are missing' });
    const user = await db.user.create({
      data: {
        name, email: email.toLowerCase(), phone, passwordHash: await bcrypt.hash(password, 12), gender, bloodGroup, occupation,
        profile: { create: { position } }, stats: { create: {} },
      },
    });
    res.status(201).json({ id: user.id, status: user.status });
  } catch {
    res.status(409).json({ message: 'This email is already registered' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const user = await db.user.findUnique({ where: { email: String(req.body.email).toLowerCase() }, include: { profile: true, stats: true, wallet: true } });
  if (!user || !(await bcrypt.compare(req.body.password, user.passwordHash))) return res.status(401).json({ message: 'Invalid email or password' });
  if (user.status === 'REJECTED') return res.status(403).json({ message: 'Account rejected' });
  const token = jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET!, { expiresIn: '7d' });
  const { passwordHash, ...safe } = user;
  res.json({ token, user: safe });
});

app.use('/api', auth);

app.get('/api/me', async (req: Authed, res) => {
  const user = await db.user.findUnique({ where: { id: req.user!.id }, include: { profile: true, stats: true, wallet: true } });
  if (!user) return res.status(404).json({ message: 'Player not found' });
  const { passwordHash, ...safe } = user;
  res.json(safe);
});

app.patch('/api/me', async (req: Authed, res) => {
  const { name, phone, gender, bloodGroup, occupation, position, strongFoot, bio, jerseyNumberPref } = req.body;
  const user = await db.user.update({
    where: { id: req.user!.id },
    data: {
      name, phone, gender, bloodGroup, occupation,
      profile: { upsert: { create: { position, strongFoot, bio, jerseyNumberPref: jerseyNumberPref ? Number(jerseyNumberPref) : null }, update: { position, strongFoot, bio, jerseyNumberPref: jerseyNumberPref ? Number(jerseyNumberPref) : null } } },
    },
    include: { profile: true, stats: true, wallet: true },
  });
  const { passwordHash, ...safe } = user;
  res.json(safe);
});

app.post('/api/me/photo', upload.single('photo'), async (req: Authed, res) => {
  if (!req.file) return res.status(400).json({ message: 'Choose a JPG, PNG, or WebP image under 5 MB' });
  const photoUrl = `/uploads/${req.file.filename}`;
  await db.playerProfile.upsert({ where: { userId: req.user!.id }, create: { userId: req.user!.id, photoUrl }, update: { photoUrl } });
  res.json({ photoUrl });
});

app.get('/api/dashboard', async (req: Authed, res) => {
  const [nextMatch, notifications, playerCount, user] = await Promise.all([
    db.match.findFirst({ where: { status: 'UPCOMING', dateTime: { gte: new Date() } }, orderBy: { dateTime: 'asc' } }),
    db.notification.findMany({ where: { OR: [{ userId: req.user!.id }, { userId: null }] }, orderBy: { createdAt: 'desc' }, take: 5 }),
    db.user.count({ where: { status: 'APPROVED' } }),
    db.user.findUnique({ where: { id: req.user!.id }, include: { stats: true, wallet: true } }),
  ]);
  res.json({ nextMatch, notifications, playerCount, stats: user?.stats, wallet: user?.wallet?.balance });
});

app.get('/api/players', async (_req, res) => res.json(await db.user.findMany({ where: { status: 'APPROVED' }, select: { id: true, name: true, role: true, profile: true, stats: true } })));
app.patch('/api/players/:id/stats', roles('ADMIN', 'MODERATOR'), async (req: Authed, res) => res.json(await db.playerStats.update({ where: { userId: req.params.id }, data: { ...req.body, updatedBy: req.user!.id } })));

app.get('/api/matches', async (_req, res) => res.json(await db.match.findMany({ orderBy: { dateTime: 'asc' } })));
app.post('/api/matches', roles('ADMIN', 'MODERATOR'), async (req: Authed, res) => res.status(201).json(await db.match.create({ data: { ...req.body, dateTime: new Date(req.body.dateTime), status: req.user!.role === 'ADMIN' ? 'UPCOMING' : 'PENDING_APPROVAL', createdById: req.user!.id } })));
app.patch('/api/matches/:id/approve', roles('ADMIN'), async (req: Authed, res) => {
  const match = await db.match.update({ where: { id: req.params.id }, data: { status: 'UPCOMING', approvedById: req.user!.id } });
  await db.notification.create({ data: { type: 'MATCH_APPROVED', message: `Match approved: ${match.opponentName || match.type}`, refId: match.id } });
  io.emit('notification:new', { message: 'A new match was approved' });
  res.json(match);
});
app.patch('/api/matches/:id/reject', roles('ADMIN'), async (req, res) => res.json(await db.match.update({ where: { id: req.params.id }, data: { status: 'REJECTED', rejectionReason: req.body.reason } })));
app.delete('/api/matches/:id', roles('ADMIN', 'MODERATOR'), async (req, res) => { await db.match.delete({ where: { id: req.params.id } }); res.status(204).end(); });

app.get('/api/events', async (_req, res) => res.json(await db.event.findMany({ orderBy: { startDate: 'asc' } })));
app.post('/api/events', roles('ADMIN'), async (req: Authed, res) => {
  const d = req.body;
  const event = await db.event.create({ data: { ...d, type: String(d.type).toUpperCase() === 'INTER' ? 'INTER' : 'INTRA', startDate: new Date(d.startDate), endDate: new Date(d.endDate), createdById: req.user!.id } });
  await db.notification.create({ data: { type: 'EVENT', message: `New event: ${event.title}`, refId: event.id } });
  res.status(201).json(event);
});

app.get('/api/jerseys', async (_req, res) => res.json(await db.jerseyPool.findMany({ include: { submissions: true }, orderBy: { deadline: 'desc' } })));
app.post('/api/jerseys', roles('ADMIN', 'MODERATOR'), async (req: Authed, res) => res.status(201).json(await db.jerseyPool.create({ data: { ...req.body, deadline: new Date(req.body.deadline), price: Number(req.body.price), createdById: req.user!.id } })));
app.post('/api/jerseys/:id/submit', async (req: Authed, res) => res.json(await db.jerseySubmission.upsert({ where: { poolId_userId: { poolId: req.params.id, userId: req.user!.id } }, update: req.body, create: { ...req.body, poolId: req.params.id, userId: req.user!.id } })));
app.patch('/api/jerseys/:id/finalize', roles('ADMIN'), async (req: Authed, res) => res.json(await db.jerseyPool.update({ where: { id: req.params.id }, data: { status: 'FINALIZED', approvedById: req.user!.id } })));

const auctionInclude = {
  teams: true,
  participants: { include: { user: { select: { id: true, name: true, profile: true } }, team: true } },
  lots: {
    include: {
      player: { select: { id: true, name: true, profile: true, stats: true } },
      wonByTeam: true,
      winner: { select: { id: true, name: true } },
      bids: { orderBy: { amount: 'desc' as const }, include: { user: { select: { id: true, name: true } } } },
    },
    orderBy: { status: 'asc' as const },
  },
};

app.get('/api/bidding', async (_req, res) => res.json(await db.biddingSession.findMany({ include: auctionInclude, orderBy: { createdAt: 'desc' } })));
app.post('/api/bidding', roles('ADMIN'), async (req: Authed, res) => res.status(201).json(await db.biddingSession.create({ data: { title: req.body.title, createdById: req.user!.id } })));
app.post('/api/bidding/:id/teams', roles('ADMIN'), async (req, res) => res.status(201).json(await db.auctionTeam.create({ data: { sessionId: req.params.id, name: req.body.name, color: req.body.color || '#22C55E' } })));
app.post('/api/bidding/:id/participants', roles('ADMIN'), async (req, res) => res.json(await db.auctionParticipant.upsert({ where: { sessionId_userId: { sessionId: req.params.id, userId: req.body.userId } }, create: { sessionId: req.params.id, userId: req.body.userId, teamId: req.body.teamId, canBid: req.body.canBid !== false }, update: { teamId: req.body.teamId, canBid: req.body.canBid !== false } })));
app.post('/api/bidding/:id/lots', roles('ADMIN'), async (req, res) => res.status(201).json(await db.biddingLot.create({ data: { sessionId: req.params.id, playerId: req.body.playerId, startingPrice: Number(req.body.startingPrice) } })));
app.patch('/api/bidding/:id/status', roles('ADMIN'), async (req, res) => res.json(await db.biddingSession.update({ where: { id: req.params.id }, data: { status: req.body.status } })));
app.patch('/api/bidding/lots/:lotId/activate', roles('ADMIN'), async (req, res) => {
  const lot = await db.$transaction(async (tx: any) => {
    const target = await tx.biddingLot.findUniqueOrThrow({ where: { id: req.params.lotId } });
    await tx.biddingLot.updateMany({ where: { sessionId: target.sessionId, status: 'ACTIVE' }, data: { status: 'UPCOMING' } });
    await tx.biddingSession.update({ where: { id: target.sessionId }, data: { status: 'LIVE' } });
    return tx.biddingLot.update({ where: { id: target.id }, data: { status: 'ACTIVE' }, include: { player: { include: { profile: true, stats: true } } } });
  });
  io.emit('auction:changed', lot);
  res.json(lot);
});
app.post('/api/bidding/lots/:lotId/bid', async (req: Authed, res) => {
  const amount = Number(req.body.amount);
  const lot = await db.biddingLot.findUnique({ where: { id: req.params.lotId } });
  if (!lot || lot.status !== 'ACTIVE') return res.status(400).json({ message: 'This player is not currently open for bidding' });
  const participant = await db.auctionParticipant.findUnique({ where: { sessionId_userId: { sessionId: lot.sessionId, userId: req.user!.id } } });
  if (!participant?.canBid) return res.status(403).json({ message: 'Admin has not approved you as a bidder for this auction' });
  const [wallet, top] = await Promise.all([db.wallet.findUnique({ where: { userId: req.user!.id } }), db.bid.findFirst({ where: { lotId: lot.id }, orderBy: { amount: 'desc' } })]);
  const minimum = Math.max(Number(lot.startingPrice), Number(top?.amount || 0) + 10000);
  if (!wallet || Number(wallet.balance) < amount || amount < minimum) return res.status(400).json({ message: `Minimum valid bid is ৳${minimum.toLocaleString('en-IN')}` });
  const bid = await db.bid.create({ data: { lotId: lot.id, userId: req.user!.id, amount }, include: { user: { select: { name: true } } } });
  io.emit('bid:update', { lotId: lot.id, currentBid: amount, bidder: bid.user.name });
  res.status(201).json(bid);
});
app.patch('/api/bidding/lots/:lotId/close', roles('ADMIN'), async (req, res) => {
  const result = await db.$transaction(async (tx: any) => {
    const lot = await tx.biddingLot.findUniqueOrThrow({ where: { id: req.params.lotId } });
    const top = await tx.bid.findFirst({ where: { lotId: lot.id }, orderBy: { amount: 'desc' } });
    if (!top) return tx.biddingLot.update({ where: { id: lot.id }, data: { status: 'SOLD' }, include: { player: true } });
    const participant = await tx.auctionParticipant.findUniqueOrThrow({ where: { sessionId_userId: { sessionId: lot.sessionId, userId: top.userId } } });
    await tx.wallet.update({ where: { userId: top.userId }, data: { balance: { decrement: top.amount } } });
    await tx.walletLedger.create({ data: { userId: top.userId, amount: top.amount, type: 'DEBIT', reason: 'Winning auction bid', refId: lot.id } });
    return tx.biddingLot.update({ where: { id: lot.id }, data: { status: 'SOLD', finalPrice: top.amount, wonByUserId: top.userId, wonByTeamId: participant.teamId }, include: { player: true, wonByTeam: true, winner: true } });
  });
  io.emit('auction:changed', result);
  res.json(result);
});

app.get('/api/admin/pending', roles('ADMIN'), async (_req, res) => res.json(await db.user.findMany({ where: { status: 'PENDING' }, include: { profile: true } })));
app.patch('/api/admin/users/:id/approve', roles('ADMIN'), async (req, res) => {
  const user = await db.user.update({ where: { id: req.params.id }, data: { status: 'APPROVED' } });
  await db.wallet.upsert({ where: { userId: user.id }, update: {}, create: { userId: user.id, balance: 2000000 } });
  await db.walletLedger.create({ data: { userId: user.id, amount: 2000000, type: 'CREDIT', reason: 'Starting virtual balance' } });
  res.json(user);
});
app.patch('/api/admin/users/:id/reject', roles('ADMIN'), async (req, res) => res.json(await db.user.update({ where: { id: req.params.id }, data: { status: 'REJECTED' } })));
app.patch('/api/admin/users/:id/role', roles('ADMIN'), async (req, res) => res.json(await db.user.update({ where: { id: req.params.id }, data: { role: req.body.role } })));

app.use((err: any, _req: any, res: any, _next: any) => {
  console.error(err);
  res.status(err?.code === 'LIMIT_FILE_SIZE' ? 400 : 500).json({ message: err?.code === 'LIMIT_FILE_SIZE' ? 'Image must be under 5 MB' : 'Server error' });
});

server.listen(Number(process.env.PORT) || 4000, () => console.log('SFT API running on http://localhost:4000'));
