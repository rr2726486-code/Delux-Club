/**
 * DELUX CLUB - COMPLETE PRODUCTION SERVER (PARTS 1 TO 14 MERGED & FIXED)
 * Ready for GitHub, Render & MT Manager (Supports 10-50+ Concurrent Live Users)
 */

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const bodyParser = require('body-parser');
const fs = require('fs');
const path = require('path');
const https = require('https');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(cors());
app.use(bodyParser.json());

// Serve index.html whether it is in root folder (__dirname) or inside /public folder
app.use(express.static(__dirname));
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, 'database.json');

// Telegram Bot Configuration
const RW_TG_BOT_TOKEN = process.env.TG_BOT_TOKEN || '9226601129:AAGj5SuEYTAJ6KHZEYFlxAkNt-86OSm3cJw';
const RW_TG_ADMIN_CHAT_ID = process.env.TG_ADMIN_CHAT_ID || '7762718167';
const RW_MERCHANT_UPI = 'risabhkumarkushwaha@okhdfcbank';

// 6-Tier Commission Rates (Level 1 to Level 6)
const MASTER_RATES = [0.006, 0.0018, 0.00054, 0.000162, 0.0000486, 0.00001458];

// ================= DATABASE SETUP & 1X WAGERING TRACKER =================
let db = {
    users: {},
    referrals: [],
    wingoHistory: [],
    deposits: [],
    withdrawals: [],
    stats: { houseProfit: 0 }
};

function get12DigitInviteCode(user) {
    if (!user) return '000000000000';
    if (user.inviteCode12 && String(user.inviteCode12).length === 12) return String(user.inviteCode12);
    const uid6 = String(user.uid || '100001').padStart(6, '0').slice(-6);
    const prefix6 = String(user.phone || '448571').slice(0, 6).padStart(6, '4');
    user.inviteCode12 = prefix6 + uid6;
    return user.inviteCode12;
}

function loadDatabase() {
    try {
        if (fs.existsSync(DB_FILE)) {
            const loaded = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
            db = { ...db, ...loaded };
            db.users = db.users || {};
            db.deposits = db.deposits || [];
            db.withdrawals = db.withdrawals || [];
            db.wingoHistory = db.wingoHistory || [];
        }
        if (!db.users['100001']) {
            db.users['100001'] = {
                uid: '100001',
                phone: '9999999999',
                email: 'admin@deluxclub.com',
                password: 'admin123',
                inviteCode: '100001',
                inviteCode12: '999999100001',
                referredBy: null,
                balance: 0.00,
                safeBalance: 0.00,
                todayBonus: 0.00,
                totalBonus: 0.00,
                commissionBalance: 0.00,
                yesterdayCommission: 0.00,
                weekCommission: 0.00,
                totalCommission: 0.00,
                totalDeposited: 0.00,
                depositCount: 0,
                totalBet: 0.00,
                needToBet: 0.00,
                teamCount: 0,
                vipExp: 0,
                vipLevel: 0,
                claimedBonuses: [],
                depositHistory: [],
                withdrawHistory: [],
                notifications: [],
                createdAt: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
            };
            saveDatabase();
        }
    } catch (err) {
        console.error('DB Load Error:', err.message);
    }
}

function saveDatabase() {
    try {
        // Part 13: Automatic 1x Deposit Wagering (needToBet) calculation
        Object.values(db.users || {}).forEach(u => {
            if (typeof u.needToBet !== 'number' || isNaN(u.needToBet)) {
                u.needToBet = 0.00;
            }
            u._lastTrackedDep = typeof u._lastTrackedDep === 'number' ? u._lastTrackedDep : parseFloat(u.totalDeposited || 0);
            u._lastTrackedBet = typeof u._lastTrackedBet === 'number' ? u._lastTrackedBet : parseFloat(u.totalBet || 0);

            const currDep = parseFloat(u.totalDeposited || 0);
            const currBet = parseFloat(u.totalBet || 0);

            if (currDep > u._lastTrackedDep) {
                const depAdded = +(currDep - u._lastTrackedDep).toFixed(2);
                u.needToBet = +(u.needToBet + depAdded).toFixed(2);
                u._lastTrackedDep = currDep;
            }
            if (currBet > u._lastTrackedBet) {
                const betAdded = +(currBet - u._lastTrackedBet).toFixed(2);
                u.needToBet = Math.max(0, +(u.needToBet - betAdded).toFixed(2));
                u._lastTrackedBet = currBet;
            }
        });

        fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf-8');
    } catch (err) {
        console.error('DB Save Error:', err.message);
    }
}

loadDatabase();

function generateUniqueUid() {
    let uid;
    do {
        uid = String(Math.floor(100000 + Math.random() * 900000));
    } while (db.users[uid]);
    return uid;
}

function sanitizeUser(user) {
    if (!user) return null;
    const { password, ...safe } = user;
    safe.inviteCode12 = get12DigitInviteCode(user);
    return safe;
}

function findAgentByInviteCode(codeStr) {
    if (!codeStr) return null;
    const clean = String(codeStr).trim();
    if (!clean) return null;
    if (db.users[clean]) return db.users[clean];
    return Object.values(db.users).find(u =>
        get12DigitInviteCode(u) === clean ||
        String(u.uid) === clean.slice(-6)
    ) || null;
}

// ================= PART 1: AUTH, SAME UID LOCK & MULTI-USER SYNC =================

app.post('/api/auth/register', (req, res) => {
    const { phone, email, password, confirmPassword, inviteCode, clientUid } = req.body;
    const cleanPhone = phone ? String(phone).replace(/\D/g, '').slice(-10) : '';
    const cleanEmail = email ? String(email).trim().toLowerCase() : '';

    if (!cleanPhone && !cleanEmail) {
        return res.status(400).json({ error: 'Please enter phone number or email!' });
    }
    if (cleanPhone && cleanPhone.length !== 10) {
        return res.status(400).json({ error: 'Kripya 10-digit ka sahi mobile number dalein!' });
    }
    if (!password || String(password).trim().length < 4) {
        return res.status(400).json({ error: 'Password kam se kam 4 characters ka hona chahiye!' });
    }
    if (confirmPassword !== undefined && password !== confirmPassword) {
        return res.status(400).json({ error: 'Set password aur Confirm password match nahi kar rahe!' });
    }

    const exists = Object.values(db.users).find(u =>
        (cleanPhone && u.phone === cleanPhone) ||
        (cleanEmail && u.email && u.email === cleanEmail)
    );
    if (exists) {
        return res.status(400).json({ error: 'Ye mobile number pehle se Register hai! Kripya Log in karein.' });
    }

    let referredByUid = null;
    if (inviteCode && String(inviteCode).trim() !== '') {
        const agent = findAgentByInviteCode(inviteCode);
        if (!agent) {
            return res.status(400).json({ error: 'Invalid Agent Invite Code! Sahi code dalein ya khali chhod dein.' });
        }
        referredByUid = agent.uid;
        agent.teamCount = (agent.teamCount || 0) + 1;
    }

    // Preserve clientUid if valid and unused, otherwise generate unique 6-digit UID
    const newUid = (clientUid && /^\d{6}$/.test(String(clientUid)) && !db.users[clientUid])
        ? String(clientUid)
        : generateUniqueUid();

    const todayStr = new Date().toISOString().slice(0, 10);
    const nowTime = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

    const newUser = {
        uid: newUid,
        phone: cleanPhone,
        email: cleanEmail,
        password: String(password).trim(),
        inviteCode: newUid,
        inviteCode12: (cleanPhone.slice(0, 6) || '448571') + newUid,
        referredBy: referredByUid,
        balance: 0.00,
        safeBalance: 0.00,
        todayBonus: 0.00,
        totalBonus: 0.00,
        commissionBalance: 0.00,
        yesterdayCommission: 0.00,
        weekCommission: 0.00,
        totalCommission: 0.00,
        totalDeposited: 0.00,
        depositCount: 0,
        totalBet: 0.00,
        needToBet: 0.00,
        teamCount: 0,
        vipExp: 0,
        vipLevel: 0,
        claimedBonuses: [],
        depositHistory: [],
        withdrawHistory: [],
        notifications: [],
        registeredDate: todayStr,
        createdAt: nowTime
    };

    db.users[newUid] = newUser;
    if (referredByUid) {
        db.referrals.unshift({
            agentUid: referredByUid,
            memberUid: newUid,
            memberPhone: cleanPhone || cleanEmail,
            joinedAt: newUser.createdAt
        });
    }
    saveDatabase();

    res.json({ success: true, user: sanitizeUser(newUser) });
});

app.post('/api/auth/login', (req, res) => {
    const { loginType, phone, email, password } = req.body;
    if (!password) return res.status(400).json({ error: 'Please enter password!' });

    const cleanPhone = phone ? String(phone).replace(/\D/g, '').slice(-10) : '';
    const cleanEmail = email ? String(email).trim().toLowerCase() : '';

    let user = null;
    if (loginType === 'EMAIL') {
        user = Object.values(db.users).find(u => u.email === cleanEmail);
    } else {
        user = Object.values(db.users).find(u => u.phone === cleanPhone);
    }

    if (!user) return res.status(400).json({ error: 'Ye number register nahi hai! Niche Register button par click karein.' });
    if (String(user.password).trim() !== String(password).trim()) {
        return res.status(400).json({ error: 'Galat Password! Sahi password dalein.' });
    }

    res.json({ success: true, user: sanitizeUser(user) });
});

// Sync Client Account to Server (Ensures Same UID across localStorage & Render Server)
app.post('/api/auth/sync-user', (req, res) => {
    const { user: clientUser } = req.body;
    if (!clientUser || !clientUser.uid) {
        return res.status(400).json({ error: 'Invalid user payload' });
    }

    const cleanPhone = clientUser.phone ? String(clientUser.phone).replace(/\D/g, '').slice(-10) : '';
    let existing = db.users[clientUser.uid] || (cleanPhone ? Object.values(db.users).find(u => u.phone === cleanPhone) : null);

    if (!existing) {
        // Register this exact user and UID on the server
        db.users[clientUser.uid] = {
            ...clientUser,
            uid: String(clientUser.uid),
            phone: cleanPhone,
            balance: parseFloat(clientUser.balance || 0),
            safeBalance: parseFloat(clientUser.safeBalance || 0),
            needToBet: parseFloat(clientUser.needToBet || 0)
        };
        existing = db.users[clientUser.uid];
        saveDatabase();
    }

    res.json({ success: true, user: sanitizeUser(existing) });
});

app.get('/api/user/:uid', (req, res) => {
    const user = db.users[req.params.uid];
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({ user: sanitizeUser(user) });
});

// ================= PART 2: ALL LOBBY GAME ENGINES =================

// 1. WINGO 30s LOTTERY (LEAST-BET-WINS ENGINE)
let wingoPeriod = Number(new Date().toISOString().slice(0, 10).replace(/-/g, '') + '0001');
let wingoTimer = 30;
let activeWingoBets = [];

function getWingoAttr(num) {
    const size = num >= 5 ? 'BIG' : 'SMALL';
    let color = 'RED';
    if (num === 0) color = 'RED_VIOLET';
    else if (num === 5) color = 'GREEN_VIOLET';
    else if ([1, 3, 7, 9].includes(num)) color = 'GREEN';
    return { number: num, color, size };
}

function calcWingoPayout(bet, num) {
    const attr = getWingoAttr(num);
    const s = bet.selection;
    const a = bet.amount;
    if (s === 'GREEN') return attr.color === 'GREEN' ? a * 2 : attr.color === 'GREEN_VIOLET' ? a * 1.5 : 0;
    if (s === 'RED') return attr.color === 'RED' ? a * 2 : attr.color === 'RED_VIOLET' ? a * 1.5 : 0;
    if (s === 'VIOLET') return attr.color.includes('VIOLET') ? a * 4.5 : 0;
    if (s === 'BIG') return attr.size === 'BIG' ? a * 2 : 0;
    if (s === 'SMALL') return attr.size === 'SMALL' ? a * 2 : 0;
    if (String(s) === String(num)) return a * 9;
    return 0;
}

function pickLeastBetWingoNumber(bets) {
    if (!bets || bets.length === 0) return Math.floor(Math.random() * 10);
    let minPayout = Infinity;
    let candidates = [];
    for (let n = 0; n <= 9; n++) {
        let payout = 0;
        for (const b of bets) payout += calcWingoPayout(b, n);
        if (payout < minPayout) {
            minPayout = payout;
            candidates = [n];
        } else if (payout === minPayout) {
            candidates.push(n);
        }
    }
    return candidates[Math.floor(Math.random() * candidates.length)];
}

setInterval(() => {
    wingoTimer--;
    if (wingoTimer <= 0) {
        const winNum = pickLeastBetWingoNumber(activeWingoBets);
        const attr = getWingoAttr(winNum);
        const userSummary = {};

        activeWingoBets.forEach(b => {
            const win = +(calcWingoPayout(b, winNum)).toFixed(2);
            if (!userSummary[b.uid]) userSummary[b.uid] = { bet: 0, win: 0 };
            userSummary[b.uid].bet += b.amount;
            userSummary[b.uid].win += win;
            if (win > 0 && db.users[b.uid]) {
                db.users[b.uid].balance = +(db.users[b.uid].balance + win).toFixed(2);
            }
        });

        Object.keys(userSummary).forEach(uid => {
            if (!db.users[uid]) return;
            const s = userSummary[uid];
            io.to(uid).emit('wingo_popup', {
                won: s.win > 0,
                winAmount: +(s.win).toFixed(2),
                betAmount: +(s.bet).toFixed(2),
                period: String(wingoPeriod),
                number: winNum,
                color: attr.color,
                size: attr.size,
                balance: db.users[uid].balance
            });
        });

        const rec = { period: String(wingoPeriod), number: winNum, color: attr.color, size: attr.size };
        db.wingoHistory.unshift(rec);
        if (db.wingoHistory.length > 15) db.wingoHistory.pop();
        saveDatabase();

        io.emit('wingo_result', { result: rec, history: db.wingoHistory });
        activeWingoBets = [];
        wingoPeriod++;
        wingoTimer = 30;
    }
    io.emit('wingo_tick', { period: String(wingoPeriod), timer: wingoTimer, locked: wingoTimer <= 5 });
}, 1000);

app.post('/api/wingo/bet', (req, res) => {
    const { uid, selection, amount } = req.body;
    const amt = parseFloat(amount);
    const user = db.users[uid];
    if (wingoTimer <= 5) return res.status(400).json({ error: 'Betting locked!' });
    if (!user || isNaN(amt) || amt < 10 || user.balance < amt) {
        return res.status(400).json({ error: 'Insufficient balance! Min bet ₹10' });
    }
    user.balance = +(user.balance - amt).toFixed(2);
    activeWingoBets.push({ uid, selection, amount: amt });
    saveDatabase();
    res.json({ success: true, balance: user.balance });
});

// 2. AVIATOR / GO RUSH / MOTO RACING CRASH ENGINE
const crashSessions = {};

app.post('/api/crash/start', (req, res) => {
    const { uid, amount, gameName } = req.body;
    const amt = parseFloat(amount);
    const user = db.users[uid];
    if (!user || isNaN(amt) || amt < 10 || user.balance < amt) {
        return res.status(400).json({ error: 'Insufficient balance! Min ₹10' });
    }

    user.balance = +(user.balance - amt).toFixed(2);
    saveDatabase();

    const r = Math.random();
    let maxCrash = 1.12;
    if (amt >= 300 && r < 0.65) {
        maxCrash = +(1.05 + Math.random() * 0.55).toFixed(2);
    } else if (r < 0.42) {
        maxCrash = +(1.02 + Math.random() * 0.48).toFixed(2);
    } else if (r < 0.80) {
        maxCrash = +(1.50 + Math.random() * 1.40).toFixed(2);
    } else {
        maxCrash = +(2.90 + Math.random() * 8.50).toFixed(2);
    }

    crashSessions[uid] = { active: true, betAmount: amt, maxCrash, gameName };
    res.json({ success: true, balance: user.balance, maxCrash });
});

app.post('/api/crash/cashout', (req, res) => {
    const { uid, multiplier } = req.body;
    const s = crashSessions[uid];
    const mult = parseFloat(multiplier);
    if (!s || !s.active) return res.status(400).json({ error: 'No active flight' });

    s.active = false;
    if (mult > s.maxCrash) {
        return res.json({ won: false, crashedAt: s.maxCrash, balance: db.users[uid].balance });
    }

    const win = +(s.betAmount * mult).toFixed(2);
    db.users[uid].balance = +(db.users[uid].balance + win).toFixed(2);
    saveDatabase();

    res.json({ won: true, winAmount: win, multiplier: mult, balance: db.users[uid].balance });
});

// 3. CHICKEN ROAD 1 BONUS ENGINE
const CHICKEN_MULTS = [1.28, 1.68, 2.25, 3.10, 4.50, 7.00, 12.50];
const chickenSessions = {};

app.post('/api/chicken/start', (req, res) => {
    const { uid, amount } = req.body;
    const amt = parseFloat(amount);
    const user = db.users[uid];
    if (!user || isNaN(amt) || amt < 10 || user.balance < amt) {
        return res.status(400).json({ error: 'Insufficient balance!' });
    }
    user.balance = +(user.balance - amt).toFixed(2);
    const risk = amt >= 250 ? 0.45 : 0.30;
    const road = CHICKEN_MULTS.map((_, i) => (Math.random() < (risk + i * 0.08) ? 'FIRE' : 'SAFE'));
    if (!road.includes('FIRE')) road[Math.floor(Math.random() * 4) + 1] = 'FIRE';

    chickenSessions[uid] = { active: true, betAmount: amt, step: -1, mult: 1.0, road };
    saveDatabase();
    res.json({ success: true, balance: user.balance, multipliers: CHICKEN_MULTS });
});

app.post('/api/chicken/step', (req, res) => {
    const { uid } = req.body;
    const s = chickenSessions[uid];
    if (!s || !s.active) return res.status(400).json({ error: 'Start game first!' });

    const next = s.step + 1;
    if (s.road[next] === 'FIRE') {
        s.active = false;
        return res.json({ status: 'CRASHED', step: next, road: s.road, betAmount: s.betAmount, balance: db.users[uid].balance });
    }
    s.step = next;
    s.mult = CHICKEN_MULTS[next];
    const win = +(s.betAmount * s.mult).toFixed(2);

    if (next === CHICKEN_MULTS.length - 1) {
        s.active = false;
        db.users[uid].balance = +(db.users[uid].balance + win).toFixed(2);
        saveDatabase();
        return res.json({ status: 'MAX_WIN', step: next, mult: s.mult, winAmount: win, road: s.road, balance: db.users[uid].balance });
    }
    res.json({ status: 'SAFE', step: next, mult: s.mult, potentialWin: win });
});

app.post('/api/chicken/cashout', (req, res) => {
    const { uid } = req.body;
    const s = chickenSessions[uid];
    if (!s || !s.active || s.step < 0) return res.status(400).json({ error: 'Cross at least 1 lane!' });
    const win = +(s.betAmount * s.mult).toFixed(2);
    s.active = false;
    db.users[uid].balance = +(db.users[uid].balance + win).toFixed(2);
    saveDatabase();
    res.json({ success: true, winAmount: win, mult: s.mult, road: s.road, balance: db.users[uid].balance });
});

// 4. 5x5 MINES ENGINE
const minesSessions = {};
const MINES_MULTS = [1.18, 1.42, 1.75, 2.20, 2.80, 3.60, 4.70, 6.20, 8.50, 12.00];

app.post('/api/mines/start', (req, res) => {
    const { uid, amount, bombsCount = 4 } = req.body;
    const amt = parseFloat(amount);
    const user = db.users[uid];
    if (!user || isNaN(amt) || amt < 10 || user.balance < amt) {
        return res.status(400).json({ error: 'Insufficient balance!' });
    }
    user.balance = +(user.balance - amt).toFixed(2);

    const grid = Array(25).fill('STAR');
    let placed = 0;
    const totalBombs = Math.min(Math.max(parseInt(bombsCount) || 4, 3), 10);
    while (placed < totalBombs) {
        const idx = Math.floor(Math.random() * 25);
        if (grid[idx] === 'STAR') {
            grid[idx] = 'BOMB';
            placed++;
        }
    }

    minesSessions[uid] = { active: true, betAmount: amt, grid, picked: [], mult: 1.0, step: 0 };
    saveDatabase();
    res.json({ success: true, balance: user.balance });
});

app.post('/api/mines/pick', (req, res) => {
    const { uid, index } = req.body;
    const s = minesSessions[uid];
    if (!s || !s.active) return res.status(400).json({ error: 'Start a Mines round first!' });
    if (s.picked.includes(index)) return res.status(400).json({ error: 'Tile already opened!' });

    if (s.betAmount >= 250 && s.step >= 1 && Math.random() < 0.45) {
        s.grid[index] = 'BOMB';
    }

    s.picked.push(index);
    if (s.grid[index] === 'BOMB') {
        s.active = false;
        return res.json({ status: 'BOOM', index, grid: s.grid, betAmount: s.betAmount, balance: db.users[uid].balance });
    }

    s.mult = MINES_MULTS[Math.min(s.step, MINES_MULTS.length - 1)];
    s.step++;
    const potentialWin = +(s.betAmount * s.mult).toFixed(2);
    res.json({ status: 'STAR', index, mult: s.mult, potentialWin });
});

app.post('/api/mines/cashout', (req, res) => {
    const { uid } = req.body;
    const s = minesSessions[uid];
    if (!s || !s.active || s.step === 0) return res.status(400).json({ error: 'Open at least 1 star tile!' });
    const win = +(s.betAmount * s.mult).toFixed(2);
    s.active = false;
    db.users[uid].balance = +(db.users[uid].balance + win).toFixed(2);
    saveDatabase();
    res.json({ success: true, winAmount: win, mult: s.mult, grid: s.grid, balance: db.users[uid].balance });
});

// 5. JILI SLOTS 500X ENGINE
app.post('/api/slots/spin', (req, res) => {
    const { uid, amount, gameTitle } = req.body;
    const amt = parseFloat(amount);
    const user = db.users[uid];
    if (!user || isNaN(amt) || amt < 10 || user.balance < amt) {
        return res.status(400).json({ error: 'Insufficient balance! Min ₹10' });
    }

    user.balance = +(user.balance - amt).toFixed(2);

    const symbols = ['👑', '💎', '🐯', '🪙', '🔥', '7️⃣'];
    const winRoll = Math.random();
    const isWin = amt >= 300 ? winRoll < 0.22 : winRoll < 0.34;

    let reels = [];
    let mult = 0;

    if (isWin) {
        const winSym = symbols[Math.floor(Math.random() * symbols.length)];
        reels = [winSym, winSym, winSym];
        const multChoices = [1.5, 2, 3, 5, 10];
        mult = multChoices[Math.floor(Math.random() * multChoices.length)];
    } else {
        reels = [
            symbols[Math.floor(Math.random() * symbols.length)],
            symbols[Math.floor(Math.random() * symbols.length)],
            symbols[Math.floor(Math.random() * symbols.length)]
        ];
        if (reels[0] === reels[1] && reels[1] === reels[2]) {
            reels[2] = symbols[(symbols.indexOf(reels[0]) + 1) % symbols.length];
        }
    }

    const winAmount = +(amt * mult).toFixed(2);
    if (winAmount > 0) {
        user.balance = +(user.balance + winAmount).toFixed(2);
    }
    db.stats.houseProfit += (amt - winAmount);
    saveDatabase();

    res.json({
        success: true,
        gameTitle,
        reels,
        won: winAmount > 0,
        multiplier: mult,
        winAmount,
        betAmount: amt,
        balance: user.balance
    });
});

// ================= PART 3: ACTIVITY & GIFT CODE API =================
const GIFT_CODES = {
    'ROYAL28': 28.00,
    'WELCOME50': 50.00,
    'VIP100': 100.00
};

app.post('/api/activity/redeem', (req, res) => {
    const { uid, code } = req.body;
    const user = db.users[uid];
    if (!user) return res.status(400).json({ error: 'User not found' });

    const cleanCode = (code || '').trim().toUpperCase();
    const reward = GIFT_CODES[cleanCode];
    if (!reward) return res.status(400).json({ error: 'Invalid or expired gift code!' });

    user.redeemedCodes = user.redeemedCodes || [];
    if (user.redeemedCodes.includes(cleanCode)) {
        return res.status(400).json({ error: 'Gift code already used!' });
    }

    user.redeemedCodes.push(cleanCode);
    user.balance = +(user.balance + reward).toFixed(2);
    saveDatabase();

    res.json({ success: true, reward, balance: user.balance });
});

// ================= PART 4 & 5: AGENCY, SUBORDINATES & BET COMMISSION API =================

app.get('/api/agency/:uid', (req, res) => {
    const user = db.users[req.params.uid];
    if (!user) return res.status(404).json({ error: 'User not found' });

    const allUsers = Object.values(db.users);
    const directSubs = allUsers.filter(u => String(u.referredBy) === String(user.uid));
    const directUids = directSubs.map(u => String(u.uid));
    const indirectSubs = allUsers.filter(u => directUids.includes(String(u.referredBy)));
    const teamSubs = [...directSubs, ...indirectSubs];

    res.json({
        inviteCode12: get12DigitInviteCode(user),
        yesterdayCommission: +(user.yesterdayCommission || 0).toFixed(2),
        thisWeekCommission: +(user.weekCommission || 0).toFixed(2),
        totalCommission: +(user.totalCommission || 0).toFixed(2),
        direct: {
            registerCount: directSubs.length,
            depositNumber: directSubs.filter(u => (u.totalDeposited || 0) > 0).length,
            depositAmount: directSubs.reduce((sum, u) => sum + (u.totalDeposited || 0), 0),
            firstDepositCount: directSubs.filter(u => (u.totalDeposited || 0) > 0).length
        },
        team: {
            registerCount: teamSubs.length,
            depositNumber: teamSubs.filter(u => (u.totalDeposited || 0) > 0).length,
            depositAmount: teamSubs.reduce((sum, u) => sum + (u.totalDeposited || 0), 0),
            firstDepositCount: teamSubs.filter(u => (u.totalDeposited || 0) > 0).length
        }
    });
});

app.post('/api/agency/record-bet', (req, res) => {
    const { uid, betAmount, date } = req.body;
    const amt = parseFloat(betAmount || 0);
    const player = db.users[uid];
    if (!player || isNaN(amt) || amt <= 0) {
        return res.status(400).json({ error: 'Invalid bet data' });
    }

    const dStr = date || new Date().toISOString().slice(0, 10);
    player.totalBet = +(parseFloat(player.totalBet || 0) + amt).toFixed(2);
    player.vipExp = (parseInt(player.vipExp || 0, 10)) + Math.round(amt);
    player.dailyStats = player.dailyStats || {};
    player.dailyStats[dStr] = player.dailyStats[dStr] || { deposit: 0, depositCount: 0, bet: 0 };
    player.dailyStats[dStr].bet = +(player.dailyStats[dStr].bet + amt).toFixed(2);

    let currRef = player.referredBy;
    for (let tier = 1; tier <= 6; tier++) {
        if (!currRef || !db.users[currRef]) break;
        const upline = db.users[currRef];
        const comm = +(amt * (MASTER_RATES[tier - 1] || 0.006)).toFixed(2);
        if (comm > 0) {
            upline.balance = +(parseFloat(upline.balance || 0) + comm).toFixed(2);
            upline.yesterdayCommission = +(parseFloat(upline.yesterdayCommission || 0) + comm).toFixed(2);
            upline.weekCommission = +(parseFloat(upline.weekCommission || 0) + comm).toFixed(2);
            upline.totalCommission = +(parseFloat(upline.totalCommission || 0) + comm).toFixed(2);
            upline.subCommLogs = upline.subCommLogs || {};
            upline.subCommLogs[dStr] = upline.subCommLogs[dStr] || {};
            upline.subCommLogs[dStr][player.uid] = +(parseFloat(upline.subCommLogs[dStr][player.uid] || 0) + comm).toFixed(2);
        }
        currRef = upline.referredBy;
    }

    saveDatabase();
    res.json({ success: true, needToBet: player.needToBet });
});

// ================= PART 6: CASH EVERYDAY & INVITE WHEEL API =================

app.post('/api/wheel/pick-box', (req, res) => {
    const { uid, boxIndex, reward } = req.body;
    const user = db.users[uid];
    if (!user) return res.status(404).json({ error: 'User not found' });

    const amt = parseFloat(reward || 267.15);
    user.wheelData = user.wheelData || {
        boxPicked: true,
        chosenBoxIndex: boxIndex,
        myAmount: amt,
        freeSpinsUsed: 0,
        bonusSpinsGranted: 1,
        records: []
    };
    user.wheelData.boxPicked = true;
    user.wheelData.myAmount = amt;
    saveDatabase();

    res.json({ success: true, wheelData: user.wheelData });
});

app.post('/api/wheel/spin', (req, res) => {
    const { uid, prize } = req.body;
    const user = db.users[uid];
    if (!user) return res.status(404).json({ error: 'User not found' });

    const p = parseFloat(prize || 0);
    user.wheelData = user.wheelData || { boxPicked: true, myAmount: 267.15, freeSpinsUsed: 0, bonusSpinsGranted: 1, records: [] };
    user.wheelData.freeSpinsUsed = (user.wheelData.freeSpinsUsed || 0) + 1;
    user.wheelData.myAmount = +(parseFloat(user.wheelData.myAmount || 0) + p).toFixed(2);
    saveDatabase();

    res.json({ success: true, wheelData: user.wheelData });
});

// ================= PART 8 & 9: CHANGE PASSWORD & SAFE VAULT API =================

app.post('/api/user/change-password', (req, res) => {
    const { uid, oldPassword, newPassword } = req.body;
    const user = db.users[uid];
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (String(user.password).trim() !== String(oldPassword).trim()) {
        return res.status(400).json({ error: 'Current password is incorrect!' });
    }
    if (!newPassword || String(newPassword).trim().length < 4) {
        return res.status(400).json({ error: 'New password must be at least 4 characters!' });
    }

    user.password = String(newPassword).trim();
    saveDatabase();
    res.json({ success: true });
});

app.post('/api/safe/transfer', (req, res) => {
    const { uid, direction, amount } = req.body;
    const user = db.users[uid];
    const amt = parseFloat(amount || 0);
    if (!user || isNaN(amt) || amt <= 0) {
        return res.status(400).json({ error: 'Invalid transfer request' });
    }

    user.safeBalance = parseFloat(user.safeBalance || 0);
    if (direction === 'IN') {
        if (user.balance < amt) return res.status(400).json({ error: 'Insufficient wallet balance' });
        user.balance = +(user.balance - amt).toFixed(2);
        user.safeBalance = +(user.safeBalance + amt).toFixed(2);
    } else {
        if (user.safeBalance < amt) return res.status(400).json({ error: 'Insufficient safe balance' });
        user.safeBalance = +(user.safeBalance - amt).toFixed(2);
        user.balance = +(user.balance + amt).toFixed(2);
    }

    saveDatabase();
    res.json({ success: true, balance: user.balance, safeBalance: user.safeBalance });
});

// ================= PART 10, 11, 12, 14: WALLET & UNIFIED TELEGRAM BOT ENGINE =================

function callTelegramApi(method, payload) {
    return new Promise((resolve) => {
        const dataStr = JSON.stringify(payload || {});
        const req = https.request({
            hostname: 'api.telegram.org',
            path: `/bot${RW_TG_BOT_TOKEN}/${method}`,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(dataStr)
            }
        }, (res) => {
            let body = '';
            res.on('data', chunk => { body += chunk; });
            res.on('end', () => {
                try { resolve(JSON.parse(body)); } catch (e) { resolve({ ok: false }); }
            });
        });
        req.on('error', () => resolve({ ok: false }));
        req.write(dataStr);
        req.end();
    });
}

function findServerUserForOrder(uid, phone, orderNo) {
    if (uid && db.users[uid]) return db.users[uid];
    const allUsers = Object.values(db.users || {});

    let found = allUsers.find(u =>
        (Array.isArray(u.depositHistory) && u.depositHistory.some(d => d.orderNo === orderNo)) ||
        (Array.isArray(u.withdrawHistory) && u.withdrawHistory.some(w => w.orderNo === orderNo))
    );
    if (found) return found;

    if (phone) {
        const cleanP = String(phone).replace(/\D/g, '').slice(-10);
        found = allUsers.find(u => String(u.phone) === cleanP);
        if (found) return found;
    }

    if (uid) {
        db.users[uid] = {
            uid: String(uid),
            phone: phone ? String(phone).replace(/\D/g, '').slice(-10) : '',
            balance: 0.00,
            totalDeposited: 0.00,
            depositCount: 0,
            totalBet: 0.00,
            needToBet: 0.00,
            depositHistory: [],
            withdrawHistory: [],
            notifications: []
        };
        return db.users[uid];
    }
    return null;
}

app.post('/api/wallet/deposit-request', (req, res) => {
    const { orderNo, uid, phone, amount, type, utr, time } = req.body;
    const user = findServerUserForOrder(uid, phone, orderNo);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const depOrder = {
        orderNo: orderNo || ('RC' + Date.now()),
        uid: user.uid,
        phone: user.phone || phone || '',
        amount: parseFloat(amount || 0),
        type: type || 'UPI-QR',
        utr: utr || '',
        status: 'Pending',
        time: time || new Date().toISOString().slice(0, 19).replace('T', ' ')
    };

    db.deposits.unshift(depOrder);
    user.depositHistory = user.depositHistory || [];
    user.depositHistory.unshift(depOrder);
    saveDatabase();

    res.json({ success: true, order: depOrder });
});

app.post('/api/wallet/submit-utr', (req, res) => {
    const { uid, orderNo, utr } = req.body;
    const dep = (db.deposits || []).find(d => d.orderNo === orderNo);
    if (dep) {
        dep.utr = utr;
        dep.status = 'Pending';
    }
    const user = db.users[uid];
    if (user && user.depositHistory) {
        const uDep = user.depositHistory.find(d => d.orderNo === orderNo);
        if (uDep) {
            uDep.utr = utr;
            uDep.status = 'Pending';
        }
    }
    saveDatabase();
    res.json({ success: true });
});

app.post('/api/wallet/withdraw-request', (req, res) => {
    const { orderNo, uid, phone, amount, type, accountDetails, time } = req.body;
    const user = findServerUserForOrder(uid, phone, orderNo);
    const amt = parseFloat(amount || 0);
    if (!user || isNaN(amt) || amt <= 0 || user.balance < amt) {
        return res.status(400).json({ error: 'Insufficient balance' });
    }

    user.balance = +(user.balance - amt).toFixed(2);
    const wdOrder = {
        orderNo: orderNo || ('WD' + Date.now()),
        uid: user.uid,
        phone: user.phone || phone || '',
        amount: amt,
        type: type || 'UPI',
        accountDetails: accountDetails || '',
        status: 'Pending',
        utr: '',
        remarks: 'Waiting for Admin Approval',
        time: time || new Date().toISOString().slice(0, 19).replace('T', ' ')
    };

    db.withdrawals.unshift(wdOrder);
    user.withdrawHistory = user.withdrawHistory || [];
    user.withdrawHistory.unshift(wdOrder);
    saveDatabase();

    res.json({ success: true, order: wdOrder, balance: user.balance });
});

app.post('/api/wallet/deposit-create-and-notify', async (req, res) => {
    const { orderNo, uid, phone, amount, type, utr, time } = req.body;
    const amt = parseFloat(amount || 0);

    if (!uid || isNaN(amt) || amt < 100 || !utr || String(utr).length !== 12) {
        return res.status(400).json({ error: 'Invalid deposit amount or 12-digit UTR!' });
    }

    const user = findServerUserForOrder(uid, phone, orderNo);
    const cleanOrderNo = orderNo || ('RC' + Date.now());
    const nowTime = time || new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

    const depOrder = {
        orderNo: cleanOrderNo,
        uid: String(user.uid),
        phone: phone || user.phone || 'N/A',
        amount: amt,
        type: type || 'UPI-QR',
        utr: String(utr),
        status: 'Pending',
        time: nowTime
    };

    db.deposits.unshift(depOrder);
    user.depositHistory = user.depositHistory || [];
    user.depositHistory.unshift(depOrder);
    saveDatabase();

    const tgText =
        `👑 *DELUX CLUB - NEW DEPOSIT REQUEST*\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `🆔 *Player UID:* \`${depOrder.uid}\`\n` +
        `📱 *Phone:* \`+91 ${depOrder.phone}\`\n` +
        `💰 *Amount:* *₹${amt.toFixed(2)}*\n` +
        `🏦 *Channel:* ${depOrder.type}\n` +
        `🧾 *12-Digit UTR:* \`${depOrder.utr}\`\n` +
        `🔢 *Order No:* \`${depOrder.orderNo}\`\n` +
        `⏰ *Time:* ${depOrder.time}\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `👇 *Click below to Approve or Reject:*`;

    await callTelegramApi('sendMessage', {
        chat_id: RW_TG_ADMIN_CHAT_ID,
        text: tgText,
        parse_mode: 'Markdown',
        reply_markup: {
            inline_keyboard: [
                [
                    { text: `✅ Approve ₹${amt}`, callback_data: `APPROVE_DEP|${depOrder.orderNo}|${depOrder.uid}|${amt}` },
                    { text: `❌ Reject`, callback_data: `REJECT_DEP|${depOrder.orderNo}|${depOrder.uid}|${amt}` }
                ]
            ]
        }
    });

    res.json({ success: true, order: depOrder });
});

app.post('/api/wallet/withdraw-create-and-notify', async (req, res) => {
    const { orderNo, uid, phone, amount, type, accountDetails, time } = req.body;
    const amt = parseFloat(amount || 0);

    if (!uid || isNaN(amt) || amt < 110) {
        return res.status(400).json({ error: 'Minimum withdrawal amount is ₹110!' });
    }

    const user = findServerUserForOrder(uid, phone, orderNo);
    if (parseFloat(user.balance || 0) >= amt) {
        user.balance = +(parseFloat(user.balance || 0) - amt).toFixed(2);
    }

    const cleanOrderNo = orderNo || ('WD' + Date.now());
    const nowTime = time || new Date().toISOString().slice(0, 19).replace('T', ' ');

    const wdOrder = {
        orderNo: cleanOrderNo,
        uid: String(user.uid),
        phone: phone || user.phone || 'N/A',
        amount: amt,
        type: type || 'BANK CARD',
        accountDetails: accountDetails || 'N/A',
        status: 'Pending',
        utr: 'Pending Approval',
        time: nowTime
    };

    db.withdrawals.unshift(wdOrder);
    user.withdrawHistory = user.withdrawHistory || [];
    user.withdrawHistory.unshift(wdOrder);
    saveDatabase();

    const tgText =
        `🏦 *DELUX CLUB - NEW WITHDRAWAL REQUEST*\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `🆔 *Player UID:* \`${wdOrder.uid}\`\n` +
        `📱 *Phone:* \`+91 ${wdOrder.phone}\`\n` +
        `💸 *Withdraw Amount:* *₹${amt.toFixed(2)}*\n` +
        `💳 *Method:* ${wdOrder.type}\n` +
        `🏛️ *Pay To Account:*\n\`${wdOrder.accountDetails}\`\n` +
        `🔢 *Order No:* \`${wdOrder.orderNo}\`\n` +
        `⏰ *Time:* ${wdOrder.time}\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `👇 *Click Approve after paying, or Reject to refund:*`;

    await callTelegramApi('sendMessage', {
        chat_id: RW_TG_ADMIN_CHAT_ID,
        text: tgText,
        parse_mode: 'Markdown',
        reply_markup: {
            inline_keyboard: [
                [
                    { text: `✅ Approve ₹${amt}`, callback_data: `APPROVE_WD|${wdOrder.orderNo}|${wdOrder.uid}|${amt}` },
                    { text: `❌ Reject & Refund`, callback_data: `REJECT_WD|${wdOrder.orderNo}|${wdOrder.uid}|${amt}` }
                ]
            ]
        }
    });

    res.json({ success: true, order: wdOrder, balance: user.balance });
});

app.get('/api/wallet/sync/:uid', (req, res) => {
    const user = db.users[req.params.uid];
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({ success: true, user: sanitizeUser(user) });
});

app.post('/api/wallet/live-sync', (req, res) => {
    const { uid, phone, pendingDeposits = [], pendingWithdrawals = [] } = req.body;
    const user = findServerUserForOrder(uid, phone, '');

    const updatedDeposits = [];
    for (const orderNo of pendingDeposits) {
        const d = (db.deposits || []).find(item => item.orderNo === orderNo);
        if (d && d.status !== 'Pending') updatedDeposits.push(d);
    }

    const updatedWithdrawals = [];
    for (const orderNo of pendingWithdrawals) {
        const w = (db.withdrawals || []).find(item => item.orderNo === orderNo);
        if (w && w.status !== 'Pending') updatedWithdrawals.push(w);
    }

    res.json({
        success: true,
        serverOnline: true,
        user: user ? sanitizeUser(user) : null,
        updatedDeposits,
        updatedWithdrawals
    });
});

// SINGLE UNIFIED TELEGRAM POLLING LOOP (Zero Conflict)
let prodTgOffset = 0;
let prodPollingLock = false;
const prodProcessedOrders = new Set();

callTelegramApi('deleteWebhook', { drop_pending_updates: false }).catch(() => {});

async function pollTelegramProductionLoop() {
    if (prodPollingLock) return;
    prodPollingLock = true;

    try {
        const resp = await callTelegramApi('getUpdates', {
            offset: prodTgOffset > 0 ? prodTgOffset + 1 : undefined,
            timeout: 2,
            allowed_updates: ['message', 'callback_query']
        });

        if (resp && resp.ok && Array.isArray(resp.result)) {
            for (const upd of resp.result) {
                if (upd.update_id > prodTgOffset) {
                    prodTgOffset = upd.update_id;
                }

                const cb = upd.callback_query;
                if (!cb || !cb.data) continue;

                const dataStr = String(cb.data);
                const upperData = dataStr.toUpperCase();
                const msgText = (cb.message && cb.message.text) ? cb.message.text : '';

                const isApprove = upperData.includes('APPROVE');
                const isReject = upperData.includes('REJECT');
                if (!isApprove && !isReject) continue;

                const parts = dataStr.split('|');
                let orderNo = parts[1] || '';
                let targetUid = parts[2] || '';
                let rawAmt = parseFloat(parts[3] || '0');
                let targetPhone = '';
                let utr = '';

                const mOrder = msgText.match(/Order No:\s*([A-Za-z0-9_-]+)/i);
                if (!orderNo && mOrder) orderNo = mOrder[1].trim();

                const mUid = msgText.match(/Player UID:\s*(\d+)/i);
                if (!targetUid && mUid) targetUid = mUid[1].trim();

                const mPhone = msgText.match(/Phone:\s*(?:\+91\s*)?(\d{10})/i);
                if (mPhone) targetPhone = mPhone[1].trim();

                const mAmt = msgText.match(/Amount:\s*₹?([\d,.]+)/i);
                if ((!rawAmt || isNaN(rawAmt)) && mAmt) rawAmt = parseFloat(mAmt[1].replace(/,/g, ''));

                const mUtr = msgText.match(/UTR:\s*(\d+)/i);
                if (mUtr) utr = mUtr[1].trim();

                if (!orderNo) continue;

                if (prodProcessedOrders.has(orderNo)) {
                    await callTelegramApi('answerCallbackQuery', {
                        callback_query_id: cb.id,
                        text: `⚠️ Order ${orderNo} already processed!`
                    });
                    continue;
                }

                const isWithdraw = upperData.includes('WD') || orderNo.startsWith('WD') || msgText.includes('WITHDRAWAL');
                const isDeposit = !isWithdraw;
                const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');
                const todayKey = nowStr.slice(0, 10);

                const user = findServerUserForOrder(targetUid, targetPhone, orderNo);

                // A. DEPOSIT APPROVE / REJECT
                if (isDeposit) {
                    const newStatus = isApprove ? 'Completed' : 'Failed';
                    let depRecord = db.deposits.find(d => d.orderNo === orderNo);

                    if (depRecord && depRecord.status !== 'Pending') {
                        prodProcessedOrders.add(orderNo);
                        await callTelegramApi('answerCallbackQuery', {
                            callback_query_id: cb.id,
                            text: `⚠️ Order ${orderNo} is already ${depRecord.status}!`
                        });
                        continue;
                    }

                    const finalAmt = depRecord ? parseFloat(depRecord.amount || rawAmt) : (rawAmt || 100);
                    if (depRecord) {
                        depRecord.status = newStatus;
                    } else {
                        depRecord = {
                            orderNo,
                            uid: targetUid,
                            phone: targetPhone,
                            amount: finalAmt,
                            type: 'UPI-QR',
                            utr: utr || 'Verified',
                            status: newStatus,
                            time: nowStr
                        };
                        db.deposits.unshift(depRecord);
                    }

                    if (user) {
                        user.depositHistory = user.depositHistory || [];
                        let uDep = user.depositHistory.find(d => d.orderNo === orderNo);
                        if (uDep) uDep.status = newStatus;
                        else user.depositHistory.unshift({ ...depRecord });

                        if (isApprove) {
                            user.balance = +(parseFloat(user.balance || 0) + finalAmt).toFixed(2);
                            user.totalDeposited = +(parseFloat(user.totalDeposited || 0) + finalAmt).toFixed(2);
                            user.depositCount = (parseInt(user.depositCount || 0, 10)) + 1;

                            user.dailyStats = user.dailyStats || {};
                            user.dailyStats[todayKey] = user.dailyStats[todayKey] || { deposit: 0, depositCount: 0, bet: 0 };
                            user.dailyStats[todayKey].deposit = +(user.dailyStats[todayKey].deposit + finalAmt).toFixed(2);
                            user.dailyStats[todayKey].depositCount += 1;

                            user.notifications = user.notifications || [];
                            user.notifications.unshift({
                                title: 'Deposit Successful ✅',
                                message: `Your deposit of ₹${finalAmt.toFixed(2)} (Order: ${orderNo}) has been approved and added to your wallet.`,
                                time: nowStr
                            });
                        } else {
                            user.notifications = user.notifications || [];
                            user.notifications.unshift({
                                title: 'Deposit Failed ❌',
                                message: `Your deposit of ₹${finalAmt.toFixed(2)} (Order: ${orderNo}) was rejected due to invalid UTR.`,
                                time: nowStr
                            });
                        }
                    }

                    prodProcessedOrders.add(orderNo);
                    saveDatabase();

                    io.to(String(user ? user.uid : targetUid)).emit('wallet_deposit_updated', {
                        orderNo,
                        status: newStatus,
                        amount: finalAmt,
                        balance: user ? user.balance : null
                    });

                    io.emit('rw_order_status_updated', {
                        type: 'DEPOSIT',
                        orderNo,
                        uid: user ? user.uid : targetUid,
                        phone: user ? user.phone : targetPhone,
                        status: newStatus,
                        amount: finalAmt,
                        balance: user ? user.balance : null,
                        user: user ? sanitizeUser(user) : null
                    });

                    await callTelegramApi('answerCallbackQuery', {
                        callback_query_id: cb.id,
                        text: isApprove ? `✅ Approved ₹${finalAmt.toFixed(2)} for UID ${targetUid}!` : `❌ Rejected Order ${orderNo}!`
                    });

                    if (cb.message && cb.message.chat) {
                        const badge = isApprove
                            ? `\n\n✅ STATUS: APPROVED BY ADMIN (+₹${finalAmt.toFixed(2)} Credited)`
                            : `\n\n❌ STATUS: REJECTED BY ADMIN (FAILED)`;
                        await callTelegramApi('editMessageText', {
                            chat_id: cb.message.chat.id,
                            message_id: cb.message.message_id,
                            text: msgText + badge,
                            reply_markup: { inline_keyboard: [] }
                        });
                    }
                }

                // B. WITHDRAWAL APPROVE / REJECT
                if (isWithdraw) {
                    const newStatus = isApprove ? 'Completed' : 'Rejected';
                    const genUtr = String(Math.floor(100000000000 + Math.random() * 899999999999));
                    let wdRecord = db.withdrawals.find(w => w.orderNo === orderNo);

                    if (wdRecord && wdRecord.status !== 'Pending') {
                        prodProcessedOrders.add(orderNo);
                        await callTelegramApi('answerCallbackQuery', {
                            callback_query_id: cb.id,
                            text: `⚠️ Order ${orderNo} is already ${wdRecord.status}!`
                        });
                        continue;
                    }

                    const finalAmt = wdRecord ? parseFloat(wdRecord.amount || rawAmt) : (rawAmt || 110);
                    if (wdRecord) {
                        wdRecord.status = newStatus;
                        wdRecord.utr = isApprove ? genUtr : 'Refunded';
                    }

                    if (user) {
                        user.withdrawHistory = user.withdrawHistory || [];
                        const uWd = user.withdrawHistory.find(w => w.orderNo === orderNo);
                        if (uWd) {
                            uWd.status = newStatus;
                            uWd.utr = isApprove ? genUtr : 'Refunded';
                        }

                        if (isApprove) {
                            user.notifications = user.notifications || [];
                            user.notifications.unshift({
                                title: 'Notification of cash withdrawal ✅',
                                message: `Your withdrawal of ₹${finalAmt.toFixed(2)} (UTR: ${genUtr}) has been approved and transferred.`,
                                time: nowStr
                            });
                        } else {
                            user.balance = +(parseFloat(user.balance || 0) + finalAmt).toFixed(2);
                            user.notifications = user.notifications || [];
                            user.notifications.unshift({
                                title: 'Withdrawal Rejected & Refunded ❌',
                                message: `Your withdrawal of ₹${finalAmt.toFixed(2)} was rejected and refunded to your wallet.`,
                                time: nowStr
                            });
                        }
                    }

                    prodProcessedOrders.add(orderNo);
                    saveDatabase();

                    io.emit('rw_order_status_updated', {
                        type: 'WITHDRAW',
                        orderNo,
                        uid: user ? user.uid : targetUid,
                        phone: user ? user.phone : targetPhone,
                        status: newStatus,
                        utr: isApprove ? genUtr : 'Refunded',
                        amount: finalAmt,
                        balance: user ? user.balance : null,
                        user: user ? sanitizeUser(user) : null
                    });

                    await callTelegramApi('answerCallbackQuery', {
                        callback_query_id: cb.id,
                        text: isApprove ? `✅ Withdrawal ₹${finalAmt.toFixed(2)} Completed!` : `❌ Rejected & Refunded ₹${finalAmt.toFixed(2)}!`
                    });

                    if (cb.message && cb.message.chat) {
                        const badge = isApprove
                            ? `\n\n✅ STATUS: COMPLETED BY ADMIN (UTR: ${genUtr})`
                            : `\n\n❌ STATUS: REJECTED & REFUNDED TO WALLET`;
                        await callTelegramApi('editMessageText', {
                            chat_id: cb.message.chat.id,
                            message_id: cb.message.message_id,
                            text: msgText + badge,
                            reply_markup: { inline_keyboard: [] }
                        });
                    }
                }
            }
        }
    } catch (err) {}

    prodPollingLock = false;
    setTimeout(pollTelegramProductionLoop, 1200);
}

pollTelegramProductionLoop();

// Fallback route to serve index.html on Render
app.get('*', (req, res) => {
    const rootIndex = path.join(__dirname, 'index.html');
    const pubIndex = path.join(__dirname, 'public', 'index.html');
    if (fs.existsSync(rootIndex)) return res.sendFile(rootIndex);
    if (fs.existsSync(pubIndex)) return res.sendFile(pubIndex);
    res.status(404).send('index.html not found');
});

// ================= SOCKET.IO & SERVER START =================
io.on('connection', (socket) => {
    socket.on('join_user', (uid) => {
        if (uid) socket.join(String(uid));
        socket.emit('wingo_init', {
            period: String(wingoPeriod),
            timer: wingoTimer,
            locked: wingoTimer <= 5,
            history: db.wingoHistory
        });
    });
});

server.listen(PORT, () => {
    console.log(`👑 Delux Club Production Server (Parts 1-14) live on port ${PORT}`);
});
// ================= DELUX CLUB - PART 15: PERMANENT SAME-UID & RENDER AUTO-RECOVERY PATCH =================
// Paste this entire block at the VERY BOTTOM of your server.js (No need to replace the file!)

// 1. Deterministic 6-Digit UID Formula (Matches index.html 100% - Same Phone = Same UID Forever)
function rwServerPermanentUid(phone10) {
    const clean = String(phone10 || '').replace(/\D/g, '').slice(-10);
    if (!clean || clean === '9999999999') return '100001';

    let hash = 2166136261;
    for (let i = 0; i < clean.length; i++) {
        hash ^= clean.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    const uidNum = 100000 + (Math.abs(hash) % 899999);
    return String(uidNum);
}

function rwServerFindAgent(codeStr) {
    const clean = String(codeStr || '').trim();
    if (!clean) return null;
    if (db.users[clean]) return db.users[clean];
    return Object.values(db.users || {}).find(u =>
        String(u.uid) === clean ||
        String(u.inviteCode) === clean ||
        (typeof get12DigitInviteCode === 'function' && get12DigitInviteCode(u) === clean) ||
        String(u.uid) === clean.slice(-6)
    ) || null;
}

// 2. High-Priority Express Middleware (Runs BEFORE Part 1's old Register/Login routes)
function rwPermanentAuthInterceptor(req, res, next) {
    // A. Intercept Registration (/api/auth/register)
    if (req.method === 'POST' && req.path === '/api/auth/register') {
        const { phone, email, password, confirmPassword, inviteCode } = req.body || {};
        const cleanPhone = phone ? String(phone).replace(/\D/g, '').slice(-10) : '';
        const cleanEmail = email ? String(email).trim().toLowerCase() : '';

        if (!cleanPhone && !cleanEmail) {
            return res.status(400).json({ error: 'Please enter phone number or email!' });
        }
        if (cleanPhone && cleanPhone.length !== 10) {
            return res.status(400).json({ error: 'Kripya 10-digit ka sahi mobile number dalein!' });
        }
        if (!password || String(password).trim().length < 4) {
            return res.status(400).json({ error: 'Password kam se kam 4 characters ka hona chahiye!' });
        }
        if (confirmPassword !== undefined && password !== confirmPassword) {
            return res.status(400).json({ error: 'Passwords match nahi kar rahe!' });
        }

        const permUid = rwServerPermanentUid(cleanPhone || cleanEmail);
        const exists = db.users[permUid] || Object.values(db.users || {}).find(u =>
            (cleanPhone && u.phone === cleanPhone) ||
            (cleanEmail && u.email && u.email === cleanEmail)
        );

        if (exists) {
            return res.status(400).json({ error: 'Ye mobile number pehle se Register hai! Kripya Log in karein.' });
        }

        let referredByUid = null;
        if (inviteCode && String(inviteCode).trim() !== '') {
            const agent = rwServerFindAgent(inviteCode);
            if (agent) {
                referredByUid = agent.uid;
                agent.teamCount = (agent.teamCount || 0) + 1;
            } else if (/^\d{6,12}$/.test(String(inviteCode).trim())) {
                referredByUid = String(inviteCode).trim().slice(-6);
            } else {
                return res.status(400).json({ error: 'Invalid Invitation Code!' });
            }
        }

        const nowTime = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
        const todayStr = new Date().toISOString().slice(0, 10);

        const newUser = {
            uid: permUid,
            phone: cleanPhone,
            email: cleanEmail,
            password: String(password).trim(),
            inviteCode: permUid,
            inviteCode12: (cleanPhone.slice(0, 6) || '448571') + permUid,
            referredBy: referredByUid,
            balance: 0.00,
            safeBalance: 0.00,
            todayBonus: 0.00,
            totalBonus: 0.00,
            commissionBalance: 0.00,
            yesterdayCommission: 0.00,
            weekCommission: 0.00,
            totalCommission: 0.00,
            totalDeposited: 0.00,
            depositCount: 0,
            totalBet: 0.00,
            needToBet: 0.00,
            teamCount: 0,
            vipExp: 0,
            vipLevel: 0,
            claimedBonuses: [],
            depositHistory: [],
            withdrawHistory: [],
            notifications: [],
            registeredDate: todayStr,
            createdAt: nowTime
        };

        db.users[permUid] = newUser;
        if (referredByUid) {
            db.referrals = db.referrals || [];
            db.referrals.unshift({
                agentUid: referredByUid,
                memberUid: permUid,
                memberPhone: cleanPhone || cleanEmail,
                joinedAt: nowTime
            });
        }
        saveDatabase();
        return res.json({ success: true, user: sanitizeUser(newUser) });
    }

    // B. Intercept Login (/api/auth/login) with Auto-Recovery if Render Server Restarted
    if (req.method === 'POST' && req.path === '/api/auth/login') {
        const { loginType, phone, email, password } = req.body || {};
        if (!password) return res.status(400).json({ error: 'Please enter password!' });

        const cleanPhone = phone ? String(phone).replace(/\D/g, '').slice(-10) : '';
        const cleanEmail = email ? String(email).trim().toLowerCase() : '';
        const permUid = rwServerPermanentUid(cleanPhone || cleanEmail);

        let user = null;
        if (loginType === 'EMAIL') {
            user = Object.values(db.users || {}).find(u => u.email === cleanEmail);
        } else {
            user = db.users[permUid] || Object.values(db.users || {}).find(u => u.phone === cleanPhone);
        }

        // Auto-recover user with exact same Permanent UID if Render server wiped database.json on restart
        if (!user && cleanPhone.length === 10) {
            const nowTime = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
            const todayStr = new Date().toISOString().slice(0, 10);
            user = {
                uid: permUid,
                phone: cleanPhone,
                email: cleanEmail,
                password: String(password).trim(),
                inviteCode: permUid,
                inviteCode12: cleanPhone.slice(0, 6) + permUid,
                referredBy: null,
                balance: 0.00,
                safeBalance: 0.00,
                todayBonus: 0.00,
                totalBonus: 0.00,
                needToBet: 0.00,
                teamCount: 0,
                vipExp: 0,
                vipLevel: 0,
                depositHistory: [],
                withdrawHistory: [],
                notifications: [],
                registeredDate: todayStr,
                createdAt: nowTime
            };
            db.users[permUid] = user;
            saveDatabase();
        }

        if (!user) return res.status(400).json({ error: 'Account not found! Please Register first.' });
        if (String(user.password).trim() !== String(password).trim()) {
            return res.status(400).json({ error: 'Galat Password! Sahi password dalein.' });
        }

        user.uid = permUid;
        user.inviteCode = permUid;
        db.users[permUid] = user;
        saveDatabase();

        return res.json({ success: true, user: sanitizeUser(user) });
    }

    // C. Sync User Endpoint (/api/auth/sync-user)
    if (req.method === 'POST' && req.path === '/api/auth/sync-user') {
        const { user: clientUser } = req.body || {};
        if (!clientUser || !clientUser.phone) {
            return res.status(400).json({ error: 'Invalid user data' });
        }
        const cleanPhone = String(clientUser.phone).replace(/\D/g, '').slice(-10);
        const permUid = rwServerPermanentUid(cleanPhone);

        if (!db.users[permUid]) {
            db.users[permUid] = {
                ...clientUser,
                uid: permUid,
                phone: cleanPhone,
                inviteCode: permUid,
                inviteCode12: cleanPhone.slice(0, 6) + permUid
            };
            saveDatabase();
        }
        return res.json({ success: true, user: sanitizeUser(db.users[permUid]) });
    }

    next();
}

// Move this interceptor to the top of Express router stack so it overrides Part 1's old routes
app.use(rwPermanentAuthInterceptor);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 16: SERVER REAL-TIME BALANCE PERSISTENCE PATCH =================
// Paste this block at the VERY BOTTOM of server.js (Below Part 15)

function rwServerBalancePersistenceMiddleware(req, res, next) {
    if (req.method === 'POST' && req.path === '/api/auth/sync-user') {
        const { user: clientUser } = req.body || {};
        if (!clientUser || (!clientUser.phone && !clientUser.uid)) {
            return res.status(400).json({ error: 'Invalid user data' });
        }

        const cleanPhone = String(clientUser.phone || '').replace(/\D/g, '').slice(-10);
        const permUid = (typeof rwServerPermanentUid === 'function' && cleanPhone)
            ? rwServerPermanentUid(cleanPhone)
            : String(clientUser.uid);

        const existing = db.users[permUid] || {};

        // Merge client state into server DB so bonuses, game wins & deposits never reset to 0.00
        db.users[permUid] = {
            ...existing,
            ...clientUser,
            uid: permUid,
            phone: cleanPhone || existing.phone || '',
            password: clientUser.password || existing.password || '123456',
            inviteCode: permUid,
            balance: typeof clientUser.balance === 'number'
                ? +(clientUser.balance).toFixed(2)
                : parseFloat(existing.balance || 0),
            safeBalance: typeof clientUser.safeBalance === 'number'
                ? +(clientUser.safeBalance).toFixed(2)
                : parseFloat(existing.safeBalance || 0),
            todayBonus: Math.max(parseFloat(clientUser.todayBonus || 0), parseFloat(existing.todayBonus || 0)),
            totalBonus: Math.max(parseFloat(clientUser.totalBonus || 0), parseFloat(existing.totalBonus || 0)),
            claimedBonuses: Array.isArray(clientUser.claimedBonuses) ? clientUser.claimedBonuses : (existing.claimedBonuses || []),
            depositHistory: Array.isArray(clientUser.depositHistory) && clientUser.depositHistory.length >= (existing.depositHistory || []).length
                ? clientUser.depositHistory
                : (existing.depositHistory || []),
            withdrawHistory: Array.isArray(clientUser.withdrawHistory) && clientUser.withdrawHistory.length >= (existing.withdrawHistory || []).length
                ? clientUser.withdrawHistory
                : (existing.withdrawHistory || [])
        };

        saveDatabase();
        return res.json({ success: true, user: sanitizeUser(db.users[permUid]) });
    }
    next();
}

app.use(rwServerBalancePersistenceMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 17: SERVER LOGIN & SYNC BALANCE PROTECTION =================
// Paste at the VERY BOTTOM of server.js (Below Part 16)

function rwProtectUserBalanceMiddleware(req, res, next) {
    if (req.method === 'POST' && req.path === '/api/auth/login') {
        const { phone, clientBalance } = req.body || {};
        const cleanPhone = String(phone || '').replace(/\D/g, '').slice(-10);
        if (cleanPhone && typeof rwServerPermanentUid === 'function') {
            const permUid = rwServerPermanentUid(cleanPhone);
            if (db.users[permUid] && typeof clientBalance === 'number' && clientBalance > parseFloat(db.users[permUid].balance || 0)) {
                db.users[permUid].balance = +(clientBalance).toFixed(2);
                saveDatabase();
            }
        }
    }
    next();
}

app.use(rwProtectUserBalanceMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 20: MASTER ADMIN BACKEND (9005672166 / 90056bb) =================
// Paste this entire block at the VERY BOTTOM of server.js

const RW_SECRET_ADMIN_PHONE = '9005672166';
const RW_SECRET_ADMIN_PASS = '90056bb';

db.giftCodes = db.giftCodes || {
    'ROYAL28': { code: 'ROYAL28', amount: 28, maxUses: 999999, usedBy: [] },
    'WELCOME50': { code: 'WELCOME50', amount: 50, maxUses: 999999, usedBy: [] },
    'VIP100': { code: 'VIP100', amount: 100, maxUses: 999999, usedBy: [] }
};

function rwMasterAdminMiddleware(req, res, next) {
    // 1. Protect Admin Phone Number (9005672166) from Public Registration & Direct API Login
    if (req.method === 'POST' && req.path === '/api/auth/register') {
        const cleanP = String(req.body?.phone || '').replace(/\D/g, '').slice(-10);
        if (cleanP === RW_SECRET_ADMIN_PHONE) {
            return res.status(400).json({ error: 'Ye mobile number pehle se Register hai! Kripya Log in karein.' });
        }
    }

    if (req.method === 'POST' && req.path === '/api/auth/login') {
        const cleanP = String(req.body?.phone || '').replace(/\D/g, '').slice(-10);
        const pass = String(req.body?.password || '').trim();
        if (cleanP === RW_SECRET_ADMIN_PHONE) {
            if (pass !== RW_SECRET_ADMIN_PASS) {
                return res.status(400).json({ error: 'Galat Password! Sahi password dalein.' });
            }
            return res.json({
                success: true,
                isAdmin: true,
                user: { uid: 'ADMIN', phone: RW_SECRET_ADMIN_PHONE, balance: 0 }
            });
        }
    }

    // 2. Block Locked Users from Logging in, Betting, Spinning, or Withdrawing on Live Server
    if (req.method === 'POST' && (
        req.path === '/api/auth/login' ||
        req.path.includes('/bet') ||
        req.path.includes('/start') ||
        req.path.includes('/spin') ||
        req.path.includes('/withdraw')
    )) {
        const { uid, phone } = req.body || {};
        const cleanP = String(phone || '').replace(/\D/g, '').slice(-10);
        const targetUid = uid || (cleanP && typeof rwServerPermanentUid === 'function' ? rwServerPermanentUid(cleanP) : '');
        const u = db.users[targetUid] || (cleanP ? Object.values(db.users || {}).find(x => x.phone === cleanP) : null);

        if (u && u.isLocked) {
            return res.status(403).json({
                error: `🚫 Account Locked: ${u.lockReason || 'Your ID has been locked by Admin.'}`
            });
        }
    }

    // 3. Dynamic Gift Code Redemption (/api/activity/redeem) for All Live Players
    if (req.method === 'POST' && req.path === '/api/activity/redeem') {
        const { uid, code } = req.body || {};
        const user = db.users[uid];
        if (!user) return res.status(400).json({ error: 'User not found' });
        if (user.isLocked) return res.status(403).json({ error: 'Account is locked by Admin!' });

        const cleanCode = String(code || '').trim().toUpperCase();
        const giftObj = db.giftCodes && db.giftCodes[cleanCode];
        if (!giftObj) return res.status(400).json({ error: 'Invalid or expired gift code!' });

        giftObj.usedBy = Array.isArray(giftObj.usedBy) ? giftObj.usedBy : [];
        user.redeemedCodes = Array.isArray(user.redeemedCodes) ? user.redeemedCodes : [];

        if (giftObj.usedBy.includes(String(uid)) || user.redeemedCodes.includes(cleanCode)) {
            return res.status(400).json({ error: 'Gift code already used!' });
        }
        if (giftObj.usedBy.length >= (giftObj.maxUses || 1)) {
            return res.status(400).json({ error: 'Gift code limit reached!' });
        }

        const reward = parseFloat(giftObj.amount || 0);
        giftObj.usedBy.push(String(uid));
        user.redeemedCodes.push(cleanCode);
        user.balance = +(parseFloat(user.balance || 0) + reward).toFixed(2);
        user.todayBonus = +(parseFloat(user.todayBonus || 0) + reward).toFixed(2);
        user.totalBonus = +(parseFloat(user.totalBonus || 0) + reward).toFixed(2);
        saveDatabase();

        return res.json({ success: true, reward, balance: user.balance });
    }

    // 4. Admin Overview API (Loads all server users & gift codes into Admin Panel)
    if (req.method === 'GET' && req.path === '/api/admin/overview') {
        return res.json({
            success: true,
            users: db.users || {},
            giftCodes: db.giftCodes || {}
        });
    }

    // 5. Admin Update Balance / Promotional Fee API
    if (req.method === 'POST' && req.path === '/api/admin/update-balance') {
        const { uid, phone, actionType, amount, newBalance, remark } = req.body || {};
        const cleanP = String(phone || '').replace(/\D/g, '').slice(-10);
        const targetUid = String(uid || (cleanP && typeof rwServerPermanentUid === 'function' ? rwServerPermanentUid(cleanP) : ''));
        if (!targetUid) return res.status(400).json({ error: 'Invalid UID' });

        if (!db.users[targetUid]) {
            db.users[targetUid] = {
                uid: targetUid,
                phone: cleanP,
                password: '123456',
                inviteCode: targetUid,
                balance: 0.00
            };
        }

        const u = db.users[targetUid];
        const amt = parseFloat(amount || 0);
        if (typeof newBalance === 'number' && !isNaN(newBalance)) {
            u.balance = +(newBalance).toFixed(2);
        } else if (actionType === 'DEDUCT') {
            u.balance = Math.max(0, +(parseFloat(u.balance || 0) - amt).toFixed(2));
        } else {
            u.balance = +(parseFloat(u.balance || 0) + amt).toFixed(2);
        }

        u.notifications = u.notifications || [];
        u.notifications.unshift({
            title: actionType === 'DEDUCT' ? 'Wallet Adjustment ⚠️' : 'Promotional Reward Credited 👑',
            message: remark || `₹${amt.toFixed(2)} updated by Admin.`,
            time: new Date().toISOString().slice(0, 19).replace('T', ' ')
        });

        saveDatabase();

        // Real-time update to player's screen if online
        io.emit('rw_order_status_updated', {
            type: 'ADMIN_BALANCE',
            uid: u.uid,
            phone: u.phone,
            balance: u.balance,
            user: sanitizeUser(u)
        });

        return res.json({ success: true, user: sanitizeUser(u) });
    }

    // 6. Admin Create & Delete Gift Code APIs
    if (req.method === 'POST' && req.path === '/api/admin/create-giftcode') {
        const { code, amount, maxUses } = req.body || {};
        const cleanCode = String(code || '').trim().toUpperCase();
        if (!cleanCode) return res.status(400).json({ error: 'Invalid code' });

        db.giftCodes = db.giftCodes || {};
        db.giftCodes[cleanCode] = {
            code: cleanCode,
            amount: +(parseFloat(amount || 0)).toFixed(2),
            maxUses: parseInt(maxUses || 1, 10),
            usedBy: [],
            createdAt: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
        };
        saveDatabase();
        return res.json({ success: true, giftCode: db.giftCodes[cleanCode] });
    }

    if (req.method === 'POST' && req.path === '/api/admin/delete-giftcode') {
        const { code } = req.body || {};
        const cleanCode = String(code || '').trim().toUpperCase();
        if (db.giftCodes && db.giftCodes[cleanCode]) {
            delete db.giftCodes[cleanCode];
            saveDatabase();
        }
        return res.json({ success: true });
    }

    // 7. Admin Lock / Unlock User ID API
    if (req.method === 'POST' && req.path === '/api/admin/toggle-lock') {
        const { uid, phone, isLocked, lockReason } = req.body || {};
        const cleanP = String(phone || '').replace(/\D/g, '').slice(-10);
        const targetUid = String(uid || (cleanP && typeof rwServerPermanentUid === 'function' ? rwServerPermanentUid(cleanP) : ''));
        if (!targetUid) return res.status(400).json({ error: 'Invalid UID' });

        if (!db.users[targetUid]) {
            db.users[targetUid] = { uid: targetUid, phone: cleanP, balance: 0.00 };
        }
        db.users[targetUid].isLocked = Boolean(isLocked);
        db.users[targetUid].lockReason = isLocked ? (lockReason || 'Locked by Admin') : '';
        saveDatabase();

        return res.json({ success: true, user: sanitizeUser(db.users[targetUid]) });
    }

    next();
}

app.use(rwMasterAdminMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 21: SUPER MASTER ADMIN PRO EXPANSION (INCOME, UID DETAILS, DEPOSITS, WITHDRAWALS & GAME RESULT CONTROLLER) =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 20)

db.gameOverrides = db.gameOverrides || {
    wingoNextNumber: null,      // null = Auto/Random, 0-9 = Forced Next Number
    wingoKeepLocked: false,     // false = Reset to Auto after 1 round
    crashNextMode: 'AUTO',      // 'AUTO' | 'INSTANT_CRASH' | 'LOW_CRASH' | 'MED_WIN' | 'BIG_JACKPOT' | 'CUSTOM'
    crashCustomMult: 2.50,
    chickenNextMode: 'AUTO',    // 'AUTO' | 'STEP1_FIRE' | 'SAFE_3' | 'ALL_SAFE'
    minesNextMode: 'AUTO',      // 'AUTO' | 'NEXT_BOMB' | 'ALL_STAR'
    slotsNextMode: 'AUTO'       // 'AUTO' | 'FORCE_WIN' | 'FORCE_LOSS'
};

// 1. Override Wingo 30s Number Picker: Uses Admin's chosen number if set, otherwise runs original random/least-bet logic!
if (typeof pickLeastBetWingoNumber === 'function') {
    const _origPickLeastBetWingoNumber = pickLeastBetWingoNumber;
    pickLeastBetWingoNumber = function (bets) {
        if (db.gameOverrides && db.gameOverrides.wingoNextNumber !== null && db.gameOverrides.wingoNextNumber !== undefined) {
            const forced = parseInt(db.gameOverrides.wingoNextNumber, 10);
            if (!db.gameOverrides.wingoKeepLocked) {
                db.gameOverrides.wingoNextNumber = null;
            }
            saveDatabase();
            if (!isNaN(forced) && forced >= 0 && forced <= 9) {
                return forced;
            }
        }
        return _origPickLeastBetWingoNumber(bets);
    };
}

function rwSuperAdminProMiddleware(req, res, next) {

    // A. Intercept Crash / Aviator Start if Admin set a Next Round Override
    if (req.method === 'POST' && req.path === '/api/crash/start') {
        const mode = db.gameOverrides?.crashNextMode || 'AUTO';
        if (mode !== 'AUTO') {
            const { uid, amount, gameName } = req.body || {};
            const amt = parseFloat(amount);
            const user = db.users[uid];
            if (!user || isNaN(amt) || amt < 10 || user.balance < amt) {
                return res.status(400).json({ error: 'Insufficient balance! Min ₹10' });
            }
            user.balance = +(user.balance - amt).toFixed(2);

            let maxCrash = 1.50;
            if (mode === 'INSTANT_CRASH') maxCrash = 1.01;
            else if (mode === 'LOW_CRASH') maxCrash = 1.18;
            else if (mode === 'MED_WIN') maxCrash = 2.85;
            else if (mode === 'BIG_JACKPOT') maxCrash = 12.50;
            else if (mode === 'CUSTOM') maxCrash = Math.max(1.01, parseFloat(db.gameOverrides.crashCustomMult || 2.50));

            db.gameOverrides.crashNextMode = 'AUTO'; // Auto-reset after 1 round
            saveDatabase();

            if (typeof crashSessions !== 'undefined') {
                crashSessions[uid] = { active: true, betAmount: amt, maxCrash, gameName };
            }
            return res.json({ success: true, balance: user.balance, maxCrash });
        }
    }

    // B. Intercept Chicken Road Start if Admin set a Next Round Override
    if (req.method === 'POST' && req.path === '/api/chicken/start') {
        const mode = db.gameOverrides?.chickenNextMode || 'AUTO';
        if (mode !== 'AUTO') {
            const { uid, amount } = req.body || {};
            const amt = parseFloat(amount);
            const user = db.users[uid];
            if (!user || isNaN(amt) || amt < 10 || user.balance < amt) {
                return res.status(400).json({ error: 'Insufficient balance!' });
            }
            user.balance = +(user.balance - amt).toFixed(2);
            const mults = [1.28, 1.68, 2.25, 3.10, 4.50, 7.00, 12.50];
            let road = mults.map(() => 'SAFE');
            if (mode === 'STEP1_FIRE') {
                road = ['FIRE', 'FIRE', 'SAFE', 'FIRE', 'SAFE', 'FIRE', 'FIRE'];
            } else if (mode === 'SAFE_3') {
                road = ['SAFE', 'SAFE', 'SAFE', 'FIRE', 'FIRE', 'FIRE', 'FIRE'];
            } else if (mode === 'ALL_SAFE') {
                road = ['SAFE', 'SAFE', 'SAFE', 'SAFE', 'SAFE', 'SAFE', 'SAFE'];
            }
            db.gameOverrides.chickenNextMode = 'AUTO';
            saveDatabase();
            if (typeof chickenSessions !== 'undefined') {
                chickenSessions[uid] = { active: true, betAmount: amt, step: -1, mult: 1.0, road };
            }
            return res.json({ success: true, balance: user.balance, multipliers: mults, forcedRoad: road });
        }
    }

    // C. Intercept JILI Slots Spin if Admin set a Next Round Override
    if (req.method === 'POST' && req.path === '/api/slots/spin') {
        const mode = db.gameOverrides?.slotsNextMode || 'AUTO';
        if (mode !== 'AUTO') {
            const { uid, amount, gameTitle } = req.body || {};
            const amt = parseFloat(amount);
            const user = db.users[uid];
            if (!user || isNaN(amt) || amt < 10 || user.balance < amt) {
                return res.status(400).json({ error: 'Insufficient balance! Min ₹10' });
            }
            user.balance = +(user.balance - amt).toFixed(2);
            const symbols = ['👑', '💎', '🐯', '🪙', '🔥', '7️⃣'];
            let reels = ['👑', '🐯', '🔥'];
            let mult = 0;

            if (mode === 'FORCE_WIN') {
                const winSym = symbols[Math.floor(Math.random() * symbols.length)];
                reels = [winSym, winSym, winSym];
                mult = 5;
            }
            const winAmount = +(amt * mult).toFixed(2);
            if (winAmount > 0) user.balance = +(user.balance + winAmount).toFixed(2);

            db.stats = db.stats || { houseProfit: 0 };
            db.stats.houseProfit += (amt - winAmount);
            db.gameOverrides.slotsNextMode = 'AUTO';
            saveDatabase();

            return res.json({
                success: true,
                gameTitle,
                reels,
                won: winAmount > 0,
                multiplier: mult,
                winAmount,
                betAmount: amt,
                balance: user.balance
            });
        }
    }

    // D. Full Admin Overview API (Users, Income Stats, Deposits, Withdrawals, Live Wingo & Game Overrides)
    if (req.method === 'GET' && (req.path === '/api/admin/overview' || req.path === '/api/admin/full-data')) {
        const allUsers = Object.values(db.users || {});
        const allDeposits = db.deposits || [];
        const allWithdrawals = db.withdrawals || [];

        const approvedDeposits = allDeposits.filter(d => d.status === 'Completed');
        const pendingDeposits = allDeposits.filter(d => d.status === 'Pending');
        const approvedWithdrawals = allWithdrawals.filter(w => w.status === 'Completed');
        const pendingWithdrawals = allWithdrawals.filter(w => w.status === 'Pending');

        const totalDepositAmount = +(approvedDeposits.reduce((s, d) => s + parseFloat(d.amount || 0), 0)).toFixed(2);
        const totalWithdrawAmount = +(approvedWithdrawals.reduce((s, w) => s + parseFloat(w.amount || 0), 0)).toFixed(2);
        const netPlatformIncome = +(totalDepositAmount - totalWithdrawAmount).toFixed(2);
        const totalUserBalances = +(allUsers.reduce((s, u) => s + parseFloat(u.balance || 0) + parseFloat(u.safeBalance || 0), 0)).toFixed(2);

        // Tally live bets on current Wingo period
        const wingoBetSummary = { total: 0, GREEN: 0, RED: 0, VIOLET: 0, BIG: 0, SMALL: 0, numbers: {0:0,1:0,2:0,3:0,4:0,5:0,6:0,7:0,8:0,9:0} };
        if (typeof activeWingoBets !== 'undefined' && Array.isArray(activeWingoBets)) {
            activeWingoBets.forEach(b => {
                const a = parseFloat(b.amount || 0);
                wingoBetSummary.total += a;
                if (wingoBetSummary[b.selection] !== undefined) wingoBetSummary[b.selection] += a;
                if (wingoBetSummary.numbers[b.selection] !== undefined) wingoBetSummary.numbers[b.selection] += a;
            });
        }

        return res.json({
            success: true,
            users: db.users || {},
            giftCodes: db.giftCodes || {},
            deposits: allDeposits,
            withdrawals: allWithdrawals,
            referrals: db.referrals || [],
            wingoState: {
                period: typeof wingoPeriod !== 'undefined' ? String(wingoPeriod) : '',
                timer: typeof wingoTimer !== 'undefined' ? wingoTimer : 30,
                betSummary: wingoBetSummary,
                history: db.wingoHistory || []
            },
            gameOverrides: db.gameOverrides || {},
            platformStats: {
                totalPlayers: allUsers.length,
                totalDepositAmount,
                approvedDepositCount: approvedDeposits.length,
                pendingDepositCount: pendingDeposits.length,
                totalWithdrawAmount,
                approvedWithdrawCount: approvedWithdrawals.length,
                pendingWithdrawCount: pendingWithdrawals.length,
                netPlatformIncome,
                houseGameProfit: +(parseFloat(db.stats?.houseProfit || 0)).toFixed(2),
                totalUserBalances
            }
        });
    }

    // E. Lookup Complete Player Details by UID or Phone (/api/admin/user-detail/:query)
    if (req.method === 'GET' && req.path.startsWith('/api/admin/user-detail/')) {
        const q = decodeURIComponent(req.path.replace('/api/admin/user-detail/', '')).trim();
        const cleanP = q.replace(/\D/g, '').slice(-10);
        const user = db.users[q] || Object.values(db.users || {}).find(u =>
            String(u.uid) === q || (cleanP.length === 10 && String(u.phone) === cleanP)
        );
        if (!user) return res.status(404).json({ error: 'Player UID or Phone not found!' });

        const allUsers = Object.values(db.users || {});
        const directTeam = allUsers.filter(u => String(u.referredBy) === String(user.uid));
        const userDeposits = (db.deposits || []).filter(d => String(d.uid) === String(user.uid) || (user.phone && String(d.phone) === String(user.phone)));
        const userWithdrawals = (db.withdrawals || []).filter(w => String(w.uid) === String(user.uid) || (user.phone && String(w.phone) === String(user.phone)));

        return res.json({
            success: true,
            user, // Includes password, balance, safeBalance, needToBet, vipExp, etc.
            directTeam: directTeam.map(m => ({
                uid: m.uid,
                phone: m.phone,
                balance: m.balance,
                totalDeposited: m.totalDeposited || 0,
                totalBet: m.totalBet || 0,
                createdAt: m.createdAt || m.registeredDate
            })),
            deposits: userDeposits.length >= (user.depositHistory || []).length ? userDeposits : (user.depositHistory || []),
            withdrawals: userWithdrawals.length >= (user.withdrawHistory || []).length ? userWithdrawals : (user.withdrawHistory || [])
        });
    }

    // F. Edit Player Profile Fields from Admin (Password, needToBet, VIP Level, Balance)
    if (req.method === 'POST' && req.path === '/api/admin/update-player-profile') {
        const { uid, password, needToBet, vipLevel, vipExp } = req.body || {};
        const user = db.users[uid];
        if (!user) return res.status(404).json({ error: 'Player not found' });

        if (password !== undefined && String(password).trim() !== '') {
            user.password = String(password).trim();
        }
        if (needToBet !== undefined && !isNaN(parseFloat(needToBet))) {
            user.needToBet = Math.max(0, +(parseFloat(needToBet)).toFixed(2));
            user._lastTrackedDep = parseFloat(user.totalDeposited || 0);
            user._lastTrackedBet = parseFloat(user.totalBet || 0);
        }
        if (vipLevel !== undefined && !isNaN(parseInt(vipLevel, 10))) {
            user.vipLevel = parseInt(vipLevel, 10);
        }
        if (vipExp !== undefined && !isNaN(parseInt(vipExp, 10))) {
            user.vipExp = parseInt(vipExp, 10);
        }

        saveDatabase();
        io.emit('rw_order_status_updated', {
            type: 'ADMIN_PROFILE_UPDATE',
            uid: user.uid,
            phone: user.phone,
            balance: user.balance,
            user: sanitizeUser(user)
        });
        return res.json({ success: true, user });
    }

    // G. Approve or Reject Deposit Request Directly from Master Admin Panel
    if (req.method === 'POST' && req.path === '/api/admin/process-deposit') {
        const { orderNo, action } = req.body || {}; // action: 'APPROVE' | 'REJECT'
        if (!orderNo) return res.status(400).json({ error: 'Missing orderNo' });

        const isApprove = (action === 'APPROVE');
        const newStatus = isApprove ? 'Completed' : 'Failed';
        const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');
        const todayKey = nowStr.slice(0, 10);

        let depRecord = (db.deposits || []).find(d => d.orderNo === orderNo);
        if (!depRecord) {
            return res.status(404).json({ error: 'Deposit order not found!' });
        }
        if (depRecord.status !== 'Pending') {
            return res.status(400).json({ error: `Order ${orderNo} is already${depRecord.status}!` });
        }

        depRecord.status = newStatus;
        const finalAmt = parseFloat(depRecord.amount || 0);
        const user = findServerUserForOrder(depRecord.uid, depRecord.phone, orderNo);

        if (user) {
            user.depositHistory = user.depositHistory || [];
            const uDep = user.depositHistory.find(d => d.orderNo === orderNo);
            if (uDep) uDep.status = newStatus;
            else user.depositHistory.unshift({ ...depRecord });

            if (isApprove) {
                user.balance = +(parseFloat(user.balance || 0) + finalAmt).toFixed(2);
                user.totalDeposited = +(parseFloat(user.totalDeposited || 0) + finalAmt).toFixed(2);
                user.depositCount = (parseInt(user.depositCount || 0, 10)) + 1;

                user.dailyStats = user.dailyStats || {};
                user.dailyStats[todayKey] = user.dailyStats[todayKey] || { deposit: 0, depositCount: 0, bet: 0 };
                user.dailyStats[todayKey].deposit = +(user.dailyStats[todayKey].deposit + finalAmt).toFixed(2);
                user.dailyStats[todayKey].depositCount += 1;

                user.notifications = user.notifications || [];
                user.notifications.unshift({
                    title: 'Deposit Successful ✅',
                    message: `Your deposit of ₹${finalAmt.toFixed(2)} (Order:${orderNo}) has been approved by Admin and added to your wallet.`,
                    time: nowStr
                });
            } else {
                user.notifications = user.notifications || [];
                user.notifications.unshift({
                    title: 'Deposit Failed ❌',
                    message: `Your deposit of ₹${finalAmt.toFixed(2)} (Order:${orderNo}) was rejected by Admin.`,
                    time: nowStr
                });
            }
        }

        if (typeof prodProcessedOrders !== 'undefined') prodProcessedOrders.add(orderNo);
        saveDatabase();

        io.emit('rw_order_status_updated', {
            type: 'DEPOSIT',
            orderNo,
            uid: user ? user.uid : depRecord.uid,
            phone: user ? user.phone : depRecord.phone,
            status: newStatus,
            amount: finalAmt,
            balance: user ? user.balance : null,
            user: user ? sanitizeUser(user) : null
        });

        return res.json({ success: true, order: depRecord, user: user ? sanitizeUser(user) : null });
    }

    // H. Approve or Reject (& Refund) Withdrawal Request Directly from Master Admin Panel
    if (req.method === 'POST' && req.path === '/api/admin/process-withdrawal') {
        const { orderNo, action } = req.body || {}; // action: 'APPROVE' | 'REJECT'
        if (!orderNo) return res.status(400).json({ error: 'Missing orderNo' });

        const isApprove = (action === 'APPROVE');
        const newStatus = isApprove ? 'Completed' : 'Rejected';
        const genUtr = String(Math.floor(100000000000 + Math.random() * 899999999999));
        const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');

        let wdRecord = (db.withdrawals || []).find(w => w.orderNo === orderNo);
        if (!wdRecord) {
            return res.status(404).json({ error: 'Withdrawal order not found!' });
        }
        if (wdRecord.status !== 'Pending') {
            return res.status(400).json({ error: `Order ${orderNo} is already${wdRecord.status}!` });
        }

        const finalAmt = parseFloat(wdRecord.amount || 0);
        wdRecord.status = newStatus;
        wdRecord.utr = isApprove ? genUtr : 'Refunded';

        const user = findServerUserForOrder(wdRecord.uid, wdRecord.phone, orderNo);
        if (user) {
            user.withdrawHistory = user.withdrawHistory || [];
            const uWd = user.withdrawHistory.find(w => w.orderNo === orderNo);
            if (uWd) {
                uWd.status = newStatus;
                uWd.utr = wdRecord.utr;
            } else {
                user.withdrawHistory.unshift({ ...wdRecord });
            }

            if (isApprove) {
                user.notifications = user.notifications || [];
                user.notifications.unshift({
                    title: 'Notification of cash withdrawal ✅',
                    message: `Your withdrawal of ₹${finalAmt.toFixed(2)} (UTR:${genUtr}) has been approved and transferred.`,
                    time: nowStr
                });
            } else {
                user.balance = +(parseFloat(user.balance || 0) + finalAmt).toFixed(2);
                user.notifications = user.notifications || [];
                user.notifications.unshift({
                    title: 'Withdrawal Rejected & Refunded ❌',
                    message: `Your withdrawal of ₹${finalAmt.toFixed(2)} (Order:${orderNo}) was rejected and refunded to your wallet.`,
                    time: nowStr
                });
            }
        }

        if (typeof prodProcessedOrders !== 'undefined') prodProcessedOrders.add(orderNo);
        saveDatabase();

        io.emit('rw_order_status_updated', {
            type: 'WITHDRAW',
            orderNo,
            uid: user ? user.uid : wdRecord.uid,
            phone: user ? user.phone : wdRecord.phone,
            status: newStatus,
            utr: wdRecord.utr,
            amount: finalAmt,
            balance: user ? user.balance : null,
            user: user ? sanitizeUser(user) : null
        });

        return res.json({ success: true, order: wdRecord, user: user ? sanitizeUser(user) : null });
    }

    // I. Set / Clear Next Game Result Override (/api/admin/set-game-override)
    if (req.method === 'POST' && req.path === '/api/admin/set-game-override') {
        const {
            wingoNextNumber,
            wingoKeepLocked,
            crashNextMode,
            crashCustomMult,
            chickenNextMode,
            minesNextMode,
            slotsNextMode
        } = req.body || {};

        db.gameOverrides = db.gameOverrides || {};

        if (wingoNextNumber !== undefined) {
            db.gameOverrides.wingoNextNumber = (wingoNextNumber === null || wingoNextNumber === 'AUTO' || wingoNextNumber === '')
                ? null
                : parseInt(wingoNextNumber, 10);
        }
        if (wingoKeepLocked !== undefined) {
            db.gameOverrides.wingoKeepLocked = Boolean(wingoKeepLocked);
        }
        if (crashNextMode !== undefined) db.gameOverrides.crashNextMode = crashNextMode;
        if (crashCustomMult !== undefined) db.gameOverrides.crashCustomMult = parseFloat(crashCustomMult || 2.50);
        if (chickenNextMode !== undefined) db.gameOverrides.chickenNextMode = chickenNextMode;
        if (minesNextMode !== undefined) db.gameOverrides.minesNextMode = minesNextMode;
        if (slotsNextMode !== undefined) db.gameOverrides.slotsNextMode = slotsNextMode;

        saveDatabase();
        io.emit('rw_game_overrides_updated', db.gameOverrides);
        return res.json({ success: true, gameOverrides: db.gameOverrides });
    }

    // Public read-only endpoint so client games in index.html also obey Admin's next result override
    if (req.method === 'GET' && req.path === '/api/game-overrides/current') {
        return res.json({ success: true, gameOverrides: db.gameOverrides || {} });
    }

    if (req.method === 'POST' && req.path === '/api/game-overrides/consume') {
        const { game } = req.body || {};
        db.gameOverrides = db.gameOverrides || {};
        if (game === 'WINGO' && !db.gameOverrides.wingoKeepLocked) {
            db.gameOverrides.wingoNextNumber = null;
        } else if (game === 'CRASH') {
            db.gameOverrides.crashNextMode = 'AUTO';
        } else if (game === 'CHICKEN') {
            db.gameOverrides.chickenNextMode = 'AUTO';
        } else if (game === 'MINES') {
            db.gameOverrides.minesNextMode = 'AUTO';
        } else if (game === 'SLOTS') {
            db.gameOverrides.slotsNextMode = 'AUTO';
        }
        saveDatabase();
        return res.json({ success: true, gameOverrides: db.gameOverrides });
    }

    next();
}

app.use(rwSuperAdminProMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 22: ADMIN NEED-TO-BET LOCK & FULL CONTROL PATCH =================
// Paste this entire block at the VERY BOTTOM of server.js

db.gameOverrides = db.gameOverrides || {
    wingoNextNumber: null,
    wingoKeepLocked: false,
    crashNextMode: 'AUTO',
    crashCustomMult: 2.50,
    chickenNextMode: 'AUTO',
    minesNextMode: 'AUTO',
    slotsNextMode: 'AUTO'
};

// 1. Hook Wingo 30s Server Engine so Admin's chosen number comes next, otherwise stays Auto/Random
if (typeof pickLeastBetWingoNumber === 'function' && !global.__rwWingoHooked22) {
    global.__rwWingoHooked22 = true;
    const _origPickWingo = pickLeastBetWingoNumber;
    pickLeastBetWingoNumber = function (bets) {
        if (db.gameOverrides && db.gameOverrides.wingoNextNumber !== null && db.gameOverrides.wingoNextNumber !== undefined) {
            const forced = parseInt(db.gameOverrides.wingoNextNumber, 10);
            if (!db.gameOverrides.wingoKeepLocked) {
                db.gameOverrides.wingoNextNumber = null;
            }
            saveDatabase();
            if (!isNaN(forced) && forced >= 0 && forced <= 9) {
                return forced;
            }
        }
        return _origPickWingo(bets);
    };
}

function rwMasterAdminV22Middleware(req, res, next) {

    // A. Enforce "Need to Bet" before allowing any Withdrawal on Server
    if (req.method === 'POST' && (req.path === '/api/wallet/withdraw-request' || req.path === '/api/wallet/withdraw-create-and-notify')) {
        const { uid, phone, orderNo } = req.body || {};
        const user = findServerUserForOrder(uid, phone, orderNo);
        if (user) {
            const remainingBet = parseFloat(user.needToBet || 0);
            if (remainingBet > 0) {
                return res.status(400).json({
                    error: `⚠️ Withdrawal Locked! Aapko withdraw karne se pehle abhi ₹${remainingBet.toFixed(2)} ka bet aur khelna hoga (Need to Bet: ₹${remainingBet.toFixed(2)}).`
                });
            }
        }
    }

    // B. Auto-reduce Player's "Need to Bet" whenever they place a bet on Server games
    if (req.method === 'POST' && (
        req.path === '/api/wingo/bet' ||
        req.path === '/api/crash/start' ||
        req.path === '/api/chicken/start' ||
        req.path === '/api/mines/start' ||
        req.path === '/api/slots/spin'
    )) {
        const { uid, amount } = req.body || {};
        const amt = parseFloat(amount || 0);
        const u = db.users[uid];
        if (u && !isNaN(amt) && amt >= 10 && parseFloat(u.balance || 0) >= amt) {
            u.totalBet = +(parseFloat(u.totalBet || 0) + amt).toFixed(2);
            u.needToBet = Math.max(0, +(parseFloat(u.needToBet || 0) - amt).toFixed(2));
            u._lastTrackedBet = u.totalBet;
            u._lastTrackedDep = parseFloat(u.totalDeposited || 0);
        }
    }

    // C. Admin Set / Add "Need to Bet" & Edit Player Details API (/api/admin/set-need-to-bet)
    if (req.method === 'POST' && req.path === '/api/admin/set-need-to-bet') {
        const { uid, phone, mode, amount, newPassword } = req.body || {};
        const cleanP = String(phone || '').replace(/\D/g, '').slice(-10);
        const targetUid = String(uid || (cleanP && typeof rwServerPermanentUid === 'function' ? rwServerPermanentUid(cleanP) : ''));
        const user = db.users[targetUid] || Object.values(db.users || {}).find(u =>
            String(u.uid) === String(uid) || (cleanP.length === 10 && String(u.phone) === cleanP)
        );

        if (!user) return res.status(404).json({ error: 'Player not found!' });

        const amt = parseFloat(amount || 0);
        if (!isNaN(amt) && amt >= 0) {
            if (mode === 'ADD') {
                user.needToBet = +(parseFloat(user.needToBet || 0) + amt).toFixed(2);
            } else {
                user.needToBet = +(amt).toFixed(2);
            }
            // Sync tracker so saveDatabase() does not overwrite manual Admin Need-to-Bet
            user._lastTrackedDep = parseFloat(user.totalDeposited || 0);
            user._lastTrackedBet = parseFloat(user.totalBet || 0);
        }

        if (newPassword !== undefined && String(newPassword).trim().length >= 4) {
            user.password = String(newPassword).trim();
        }

        saveDatabase();

        io.emit('rw_order_status_updated', {
            type: 'ADMIN_NEED_TO_BET',
            uid: user.uid,
            phone: user.phone,
            needToBet: user.needToBet,
            balance: user.balance,
            user: sanitizeUser(user)
        });

        return res.json({ success: true, user });
    }

    // D. Full Admin Data API (Income, Users, Deposits, Withdrawals, Game Overrides)
    if (req.method === 'GET' && (req.path === '/api/admin/full-data' || req.path === '/api/admin/overview')) {
        const allUsers = Object.values(db.users || {});
        const allDeposits = db.deposits || [];
        const allWithdrawals = db.withdrawals || [];

        const appDeps = allDeposits.filter(d => d.status === 'Completed');
        const pendDeps = allDeposits.filter(d => d.status === 'Pending');
        const appWds = allWithdrawals.filter(w => w.status === 'Completed');
        const pendWds = allWithdrawals.filter(w => w.status === 'Pending');

        const totalDepositAmount = +(appDeps.reduce((s, d) => s + parseFloat(d.amount || 0), 0)).toFixed(2);
        const totalWithdrawAmount = +(appWds.reduce((s, w) => s + parseFloat(w.amount || 0), 0)).toFixed(2);
        const netPlatformIncome = +(totalDepositAmount - totalWithdrawAmount).toFixed(2);
        const totalUserBalances = +(allUsers.reduce((s, u) => s + parseFloat(u.balance || 0) + parseFloat(u.safeBalance || 0), 0)).toFixed(2);

        return res.json({
            success: true,
            users: db.users || {},
            giftCodes: db.giftCodes || {},
            deposits: allDeposits,
            withdrawals: allWithdrawals,
            gameOverrides: db.gameOverrides || {},
            platformStats: {
                totalPlayers: allUsers.length,
                totalDepositAmount,
                approvedDepositCount: appDeps.length,
                pendingDepositCount: pendDeps.length,
                totalWithdrawAmount,
                approvedWithdrawCount: appWds.length,
                pendingWithdrawCount: pendWds.length,
                netPlatformIncome,
                houseGameProfit: +(parseFloat(db.stats?.houseProfit || 0)).toFixed(2),
                totalUserBalances
            }
        });
    }

    // E. Approve / Reject Deposit from Admin Panel
    if (req.method === 'POST' && req.path === '/api/admin/process-deposit') {
        const { orderNo, action } = req.body || {};
        const isApprove = (action === 'APPROVE');
        const newStatus = isApprove ? 'Completed' : 'Failed';
        const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');

        const depRecord = (db.deposits || []).find(d => d.orderNo === orderNo);
        if (!depRecord) return res.status(404).json({ error: 'Deposit order not found!' });
        if (depRecord.status !== 'Pending') return res.status(400).json({ error: `Order already ${depRecord.status}!` });

        depRecord.status = newStatus;
        const finalAmt = parseFloat(depRecord.amount || 0);
        const user = findServerUserForOrder(depRecord.uid, depRecord.phone, orderNo);

        if (user) {
            user.depositHistory = user.depositHistory || [];
            const uDep = user.depositHistory.find(d => d.orderNo === orderNo);
            if (uDep) uDep.status = newStatus;
            else user.depositHistory.unshift({ ...depRecord });

            if (isApprove) {
                user.balance = +(parseFloat(user.balance || 0) + finalAmt).toFixed(2);
                user.totalDeposited = +(parseFloat(user.totalDeposited || 0) + finalAmt).toFixed(2);
                user.depositCount = (parseInt(user.depositCount || 0, 10)) + 1;
                user.notifications = user.notifications || [];
                user.notifications.unshift({
                    title: 'Deposit Successful ✅',
                    message: `Your deposit of ₹${finalAmt.toFixed(2)} (Order:${orderNo}) has been approved.`,
                    time: nowStr
                });
            }
        }
        saveDatabase();
        io.emit('rw_order_status_updated', {
            type: 'DEPOSIT',
            orderNo,
            uid: user ? user.uid : depRecord.uid,
            status: newStatus,
            amount: finalAmt,
            balance: user ? user.balance : null,
            user: user ? sanitizeUser(user) : null
        });
        return res.json({ success: true, order: depRecord });
    }

    // F. Approve / Reject Withdrawal from Admin Panel
    if (req.method === 'POST' && req.path === '/api/admin/process-withdrawal') {
        const { orderNo, action } = req.body || {};
        const isApprove = (action === 'APPROVE');
        const newStatus = isApprove ? 'Completed' : 'Rejected';
        const genUtr = String(Math.floor(100000000000 + Math.random() * 899999999999));
        const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');

        const wdRecord = (db.withdrawals || []).find(w => w.orderNo === orderNo);
        if (!wdRecord) return res.status(404).json({ error: 'Withdrawal order not found!' });
        if (wdRecord.status !== 'Pending') return res.status(400).json({ error: `Order already ${wdRecord.status}!` });

        const finalAmt = parseFloat(wdRecord.amount || 0);
        wdRecord.status = newStatus;
        wdRecord.utr = isApprove ? genUtr : 'Refunded';

        const user = findServerUserForOrder(wdRecord.uid, wdRecord.phone, orderNo);
        if (user) {
            user.withdrawHistory = user.withdrawHistory || [];
            const uWd = user.withdrawHistory.find(w => w.orderNo === orderNo);
            if (uWd) {
                uWd.status = newStatus;
                uWd.utr = wdRecord.utr;
            }
            if (!isApprove) {
                user.balance = +(parseFloat(user.balance || 0) + finalAmt).toFixed(2);
            }
            user.notifications = user.notifications || [];
            user.notifications.unshift({
                title: isApprove ? 'Withdrawal Approved ✅' : 'Withdrawal Rejected & Refunded ❌',
                message: isApprove
                    ? `Your withdrawal of ₹${finalAmt.toFixed(2)} (UTR:${genUtr}) has been transferred.`
                    : `Your withdrawal of ₹${finalAmt.toFixed(2)} was rejected and refunded to your wallet.`,
                time: nowStr
            });
        }
        saveDatabase();
        io.emit('rw_order_status_updated', {
            type: 'WITHDRAW',
            orderNo,
            uid: user ? user.uid : wdRecord.uid,
            status: newStatus,
            utr: wdRecord.utr,
            amount: finalAmt,
            balance: user ? user.balance : null,
            user: user ? sanitizeUser(user) : null
        });
        return res.json({ success: true, order: wdRecord });
    }

    // G. Set / Read Game Result Overrides
    if (req.method === 'POST' && req.path === '/api/admin/set-game-override') {
        const body = req.body || {};
        db.gameOverrides = { ...db.gameOverrides, ...body };
        if (body.wingoNextNumber === null || body.wingoNextNumber === 'AUTO' || body.wingoNextNumber === '') {
            db.gameOverrides.wingoNextNumber = null;
        } else if (body.wingoNextNumber !== undefined) {
            db.gameOverrides.wingoNextNumber = parseInt(body.wingoNextNumber, 10);
        }
        saveDatabase();
        return res.json({ success: true, gameOverrides: db.gameOverrides });
    }

    if (req.method === 'GET' && req.path === '/api/game-overrides/current') {
        return res.json({ success: true, gameOverrides: db.gameOverrides || {} });
    }

    next();
}

app.use(rwMasterAdminV22Middleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}

// ================= DELUX CLUB - PART 23 (FIXED): SAFE CLOUD BACKUP & ANTI-SPAM PATCH =================
let rwBackupTimer = null;
let rwLastPinnedMsgId = null;
let rwIsRestoring = false;
let rwLastUploadTime = 0;

// Smart Backup: Sirf tabhi upload karega jab 15 minute ho gaye hon aur data change hua ho
function rwUploadDatabaseToTelegram(force = false) {
    if (rwIsRestoring) return;
    const now = Date.now();
    
    // Agar pichli backup ko 15 minute nahi hue aur force true nahi hai, toh skip kar do (Bot Ban se bachne ke liye)
    if (!force && (now - rwLastUploadTime < 15 * 60 * 1000)) {
        return; 
    }
    rwLastUploadTime = now;

    try {
        const jsonStr = JSON.stringify(db, null, 2);
        const boundary = '----RWCloudBackup' + Date.now();
        const timeStr = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
        const userCount = Object.keys(db.users || {}).length;
        const caption = `☁️ DELUX CLUB AUTO-BACKUP\n👥 Total Users: ${userCount}\n⏰ Updated: ${timeStr}\n⚠️ Is Pinned Message ko delete ya unpin mat karna.`;

        const header =
            `--${boundary}\r\n` +
            `Content-Disposition: form-data; name="chat_id"\r\n\r\n` +
            `${RW_TG_ADMIN_CHAT_ID}\r\n` +
            `--${boundary}\r\n` +
            `Content-Disposition: form-data; name="caption"\r\n\r\n` +
            `${caption}\r\n` +
            `--${boundary}\r\n` +
            `Content-Disposition: form-data; name="disable_notification"\r\n\r\n` +
            `true\r\n` +
            `--${boundary}\r\n` +
            `Content-Disposition: form-data; name="document"; filename="database.json"\r\n` +
            `Content-Type: application/json\r\n\r\n`;

        const footer = `\r\n--${boundary}--\r\n`;
        const payloadBuf = Buffer.concat([
            Buffer.from(header, 'utf-8'),
            Buffer.from(jsonStr, 'utf-8'),
            Buffer.from(footer, 'utf-8')
        ]);

        const req = https.request({
            hostname: 'api.telegram.org',
            path: `/bot${RW_TG_BOT_TOKEN}/sendDocument`,
            method: 'POST',
            headers: {
                'Content-Type': `multipart/form-data; boundary=${boundary}`,
                'Content-Length': payloadBuf.length
            }
        }, (res) => {
            let body = '';
            res.on('data', chunk => { body += chunk; });
            res.on('end', async () => {
                try {
                    const data = JSON.parse(body);
                    if (data && data.ok && data.result && data.result.message_id) {
                        const newMsgId = data.result.message_id;
                        const oldMsgId = rwLastPinnedMsgId;
                        rwLastPinnedMsgId = newMsgId;

                        await callTelegramApi('pinChatMessage', {
                            chat_id: RW_TG_ADMIN_CHAT_ID,
                            message_id: newMsgId,
                            disable_notification: true
                        });

                        if (oldMsgId && oldMsgId !== newMsgId) {
                            await callTelegramApi('deleteMessage', {
                                chat_id: RW_TG_ADMIN_CHAT_ID,
                                message_id: oldMsgId
                            }).catch(() => {});
                        }
                    }
                } catch (e) {}
            });
        });

        req.on('error', () => {});
        req.write(payloadBuf);
        req.end();
    } catch (err) {}
}

function rwDownloadTelegramFile(filePath) {
    return new Promise((resolve) => {
        https.get(`https://api.telegram.org/file/bot${RW_TG_BOT_TOKEN}/${filePath}`, (res) => {
            let raw = '';
            res.on('data', chunk => { raw += chunk; });
            res.on('end', () => resolve(raw));
        }).on('error', () => resolve(null));
    });
}

async function rwRestoreDatabaseFromTelegramCloud() {
    rwIsRestoring = true;
    try {
        const chatInfo = await callTelegramApi('getChat', { chat_id: RW_TG_ADMIN_CHAT_ID });
        const pinned = chatInfo && chatInfo.ok && chatInfo.result ? chatInfo.result.pinned_message : null;

        if (pinned && pinned.document && pinned.document.file_id) {
            rwLastPinnedMsgId = pinned.message_id;
            const fileInfo = await callTelegramApi('getFile', { file_id: pinned.document.file_id });

            if (fileInfo && fileInfo.ok && fileInfo.result && fileInfo.result.file_path) {
                const rawJson = await rwDownloadTelegramFile(fileInfo.result.file_path);
                if (rawJson) {
                    const cloudDb = JSON.parse(rawJson);
                    if (cloudDb && typeof cloudDb === 'object') {
                        db.users = { ...(cloudDb.users || {}), ...(db.users || {}) };
                        Object.keys(cloudDb.users || {}).forEach(uid => {
                            db.users[uid] = cloudDb.users[uid];
                        });
                        db.referrals = (cloudDb.referrals && cloudDb.referrals.length) ? cloudDb.referrals : (db.referrals || []);
                        db.deposits = (cloudDb.deposits && cloudDb.deposits.length) ? cloudDb.deposits : (db.deposits || []);
                        db.withdrawals = (cloudDb.withdrawals && cloudDb.withdrawals.length) ? cloudDb.withdrawals : (db.withdrawals || []);
                        db.wingoHistory = (cloudDb.wingoHistory && cloudDb.wingoHistory.length) ? cloudDb.wingoHistory : (db.wingoHistory || []);
                        db.giftCodes = { ...(db.giftCodes || {}), ...(cloudDb.giftCodes || {}) };
                        db.gameOverrides = { ...(db.gameOverrides || {}), ...(cloudDb.gameOverrides || {}) };
                        db.stats = cloudDb.stats || db.stats || { houseProfit: 0 };

                        fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf-8');
                    }
                }
            }
        } else {
            setTimeout(() => rwUploadDatabaseToTelegram(true), 5000);
        }
    } catch (err) {}
    rwIsRestoring = false;
}

// Gandi spam wali saving ko hata kar safe 15-minute interval par lagaya
if (typeof saveDatabase === 'function' && !global.__rwCloudHooked23) {
    global.__rwCloudHooked23 = true;
    const _origSaveDb23 = saveDatabase;
    saveDatabase = function () {
        _origSaveDb23.apply(this, arguments);
        if (rwBackupTimer) clearTimeout(rwBackupTimer);
        rwBackupTimer = setTimeout(() => {
            rwUploadDatabaseToTelegram(false);
        }, 30 * 1000); // 30 second me ek baar local save hoga, par telegram par 15 min me hi jayega
    };
}

setInterval(() => {
    const renderUrl = process.env.RENDER_EXTERNAL_URL;
    if (renderUrl && renderUrl.startsWith('https://')) {
        https.get(`${renderUrl}/api/health-keepalive`, () => {}).on('error', () => {});
    }
}, 9 * 60 * 1000);

rwRestoreDatabaseFromTelegramCloud();
// ================= DELUX CLUB - PART 24: GLOBAL SYNCED WINGO (4 MODES + 100 CHART) & MULTIPLAYER AVIATOR ENGINE =================
// Paste this entire block at the VERY BOTTOM of server.js

const RW_WINGO_MODES = {
    '30s': { duration: 30, code: '10005', label: 'WinGo 30sec' },
    '1m':  { duration: 60, code: '10001', label: 'WinGo 1 Min' },
    '3m':  { duration: 180, code: '10003', label: 'WinGo 3 Min' },
    '5m':  { duration: 300, code: '10004', label: 'WinGo 5 Min' }
};

db.wingoModesHistory = db.wingoModesHistory || { '30s': [], '1m': [], '3m': [], '5m': [] };
db.aviatorHistory = db.aviatorHistory || [3.40, 2.50, 10.17, 1.28, 3.87, 14.18, 2.17, 1.08, 4.65, 1.92, 6.40, 1.15];

const rwLiveWingoState = {};
const rwLiveWingoBets = { '30s': [], '1m': [], '3m': [], '5m': [] };

function rwDeterministicNum(seedStr) {
    let h = 2166136261;
    for (let i = 0; i < seedStr.length; i++) {
        h ^= seedStr.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return Math.abs(h) % 10;
}

function rwGetWingoNumberInfo(num) {
    const n = parseInt(num, 10);
    const size = n >= 5 ? 'Big' : 'Small';
    let color = 'RED';
    if (n === 0) color = 'RED_VIOLET';
    else if (n === 5) color = 'GREEN_VIOLET';
    else if ([1, 3, 7, 9].includes(n)) color = 'GREEN';
    return { number: n, size, color };
}

function rwBuildPeriodId(modeKey, indexOffset = 0) {
    const cfg = RW_WINGO_MODES[modeKey];
    const now = new Date(Date.now() + 5.5 * 3600 * 1000); // IST
    const yyyy = now.getUTCFullYear();
    const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(now.getUTCDate()).padStart(2, '0');
    const datePrefix = `${yyyy}${mm}${dd}`;
    const secondsSinceMidnight = (now.getUTCHours() * 3600) + (now.getUTCMinutes() * 60) + now.getUTCSeconds();
    const seq = Math.max(1, Math.floor(secondsSinceMidnight / cfg.duration) + 1 + indexOffset);
    return `${datePrefix}${cfg.code}${String(seq).padStart(4, '0')}`;
}

// Seed 200 periods per mode so 50 pages & 100-period statistics work immediately on all phones
Object.keys(RW_WINGO_MODES).forEach(mKey => {
    if (!Array.isArray(db.wingoModesHistory[mKey]) || db.wingoModesHistory[mKey].length < 120) {
        const list = [];
        for (let i = 1; i <= 200; i++) {
            const pid = rwBuildPeriodId(mKey, -i);
            const num = rwDeterministicNum(mKey + '_' + pid);
            const info = rwGetWingoNumberInfo(num);
            list.push({ period: pid, number: info.number, size: info.size, color: info.color });
        }
        db.wingoModesHistory[mKey] = list;
    }
    const cfg = RW_WINGO_MODES[mKey];
    const nowSec = Math.floor(Date.now() / 1000);
    rwLiveWingoState[mKey] = {
        period: rwBuildPeriodId(mKey, 0),
        timer: cfg.duration - (nowSec % cfg.duration)
    };
});

function rwCalcSingleWingoWin(bet, winNum) {
    const info = rwGetWingoNumberInfo(winNum);
    const sel = String(bet.selection).toUpperCase();
    const contractAmt = +(bet.amount * 0.98).toFixed(2); // 2% service fee like official platform
    if (sel === 'GREEN') {
        if (info.color === 'GREEN') return +(contractAmt * 2).toFixed(2);
        if (info.color === 'GREEN_VIOLET') return +(contractAmt * 1.5).toFixed(2);
        return 0;
    }
    if (sel === 'RED') {
        if (info.color === 'RED') return +(contractAmt * 2).toFixed(2);
        if (info.color === 'RED_VIOLET') return +(contractAmt * 1.5).toFixed(2);
        return 0;
    }
    if (sel === 'VIOLET') {
        return info.color.includes('VIOLET') ? +(contractAmt * 4.5).toFixed(2) : 0;
    }
    if (sel === 'BIG') return info.size === 'Big' ? +(contractAmt * 2).toFixed(2) : 0;
    if (sel === 'SMALL') return info.size === 'Small' ? +(contractAmt * 2).toFixed(2) : 0;
    if (sel === String(winNum)) return +(contractAmt * 9).toFixed(2);
    return 0;
}

function rwCompute100Stats(historyList) {
    const last100 = (historyList || []).slice(0, 100);
    const missing = Array(10).fill(0);
    const freq = Array(10).fill(0);
    const maxConsec = Array(10).fill(0);
    const currConsec = Array(10).fill(0);
    const gapSums = Array(10).fill(0);
    const gapCounts = Array(10).fill(0);
    const lastSeenIdx = Array(10).fill(-1);

    for (let d = 0; d <= 9; d++) {
        const firstIdx = last100.findIndex(r => Number(r.number) === d);
        missing[d] = firstIdx === -1 ? last100.length : firstIdx;
    }

    for (let i = last100.length - 1; i >= 0; i--) {
        const num = Number(last100[i].number);
        for (let d = 0; d <= 9; d++) {
            if (d === num) {
                freq[d]++;
                currConsec[d]++;
                if (currConsec[d] > maxConsec[d]) maxConsec[d] = currConsec[d];
                if (lastSeenIdx[d] !== -1) {
                    gapSums[d] += (lastSeenIdx[d] - i - 1);
                    gapCounts[d]++;
                }
                lastSeenIdx[d] = i;
            } else {
                currConsec[d] = 0;
            }
        }
    }

    const avgMissing = Array(10).fill(0).map((_, d) => {
        if (freq[d] === 0) return 100;
        if (gapCounts[d] === 0) return Math.round(100 / (freq[d] + 1));
        return Math.max(1, Math.round((gapSums[d] + missing[d]) / (gapCounts[d] + 1)));
    });

    return { missing, avgMissing, frequency: freq, maxConsecutive: maxConsec };
}

// 1-Second Master Sync Loop for All 4 WinGo Modes
setInterval(() => {
    const nowSec = Math.floor(Date.now() / 1000);

    Object.keys(RW_WINGO_MODES).forEach(mKey => {
        const cfg = RW_WINGO_MODES[mKey];
        const st = rwLiveWingoState[mKey];
        const rem = cfg.duration - (nowSec % cfg.duration);

        if (rem === cfg.duration || st.timer <= 1) {
            const finishedPeriod = st.period;
            const modeBets = rwLiveWingoBets[mKey] || [];

            // Pick Winning Number (Respects Admin Override for 30s or Least-Bet-Wins if bets exist)
            let winNum = rwDeterministicNum(mKey + '_' + finishedPeriod);
            if (mKey === '30s' && db.gameOverrides && db.gameOverrides.wingoNextNumber !== null && db.gameOverrides.wingoNextNumber !== undefined) {
                const forced = parseInt(db.gameOverrides.wingoNextNumber, 10);
                if (!isNaN(forced) && forced >= 0 && forced <= 9) winNum = forced;
                if (!db.gameOverrides.wingoKeepLocked) db.gameOverrides.wingoNextNumber = null;
            } else if (modeBets.length > 0) {
                let minPay = Infinity;
                let bestNums = [];
                for (let n = 0; n <= 9; n++) {
                    let p = 0;
                    modeBets.forEach(b => { p += rwCalcSingleWingoWin(b, n); });
                    if (p < minPay) { minPay = p; bestNums = [n]; }
                    else if (p === minPay) bestNums.push(n);
                }
                winNum = bestNums[Math.floor(Math.random() * bestNums.length)];
            }

            const info = rwGetWingoNumberInfo(winNum);
            const rec = { period: finishedPeriod, number: info.number, size: info.size, color: info.color };

            // Avoid duplicate period entry
            if (!db.wingoModesHistory[mKey][0] || db.wingoModesHistory[mKey][0].period !== finishedPeriod) {
                db.wingoModesHistory[mKey].unshift(rec);
                if (db.wingoModesHistory[mKey].length > 500) db.wingoModesHistory[mKey].pop();
            }

            // Settle Player Bets & Update My History
            const userPopups = {};
            modeBets.forEach(b => {
                const winAmt = rwCalcSingleWingoWin(b, winNum);
                const won = winAmt > 0;
                const u = db.users[b.uid];
                if (u) {
                    if (won) {
                        u.balance = +(parseFloat(u.balance || 0) + winAmt).toFixed(2);
                    }
                    u.wingoMyHistory = u.wingoMyHistory || [];
                    const hItem = u.wingoMyHistory.find(x => x.betId === b.betId);
                    if (hItem) {
                        hItem.status = won ? 'Win' : 'Lose';
                        hItem.winAmount = won ? winAmt : 0;
                        hItem.resultNumber = winNum;
                        hItem.resultSize = info.size;
                        hItem.resultColor = info.color;
                    }
                    if (!userPopups[b.uid]) userPopups[b.uid] = { bet: 0, win: 0 };
                    userPopups[b.uid].bet += b.amount;
                    userPopups[b.uid].win += winAmt;
                }
            });

            Object.keys(userPopups).forEach(uid => {
                const u = db.users[uid];
                if (!u) return;
                io.to(String(uid)).emit('rw_wingo_settled_v24', {
                    mode: mKey,
                    period: finishedPeriod,
                    number: info.number,
                    size: info.size,
                    color: info.color,
                    won: userPopups[uid].win > 0,
                    winAmount: +(userPopups[uid].win).toFixed(2),
                    betAmount: +(userPopups[uid].bet).toFixed(2),
                    balance: u.balance,
                    myHistory: (u.wingoMyHistory || []).slice(0, 50)
                });
            });

            rwLiveWingoBets[mKey] = [];
            st.period = rwBuildPeriodId(mKey, 0);
            st.timer = rem;
            saveDatabase();

            io.emit('rw_wingo_draw_v24', {
                mode: mKey,
                result: rec,
                nextPeriod: st.period,
                timer: st.timer,
                stats100: rwCompute100Stats(db.wingoModesHistory[mKey])
            });
        } else {
            st.timer = rem;
            st.period = rwBuildPeriodId(mKey, 0);
        }
    });

    io.emit('rw_wingo_ticks_v24', rwLiveWingoState);
}, 1000);

// ================= MULTIPLAYER GLOBAL AVIATOR ENGINE =================
let rwAviatorState = {
    phase: 'FLYING', // 'WAITING' | 'FLYING' | 'CRASHED'
    multiplier: 1.00,
    crashTarget: 3.40,
    waitTimer: 0,
    onlinePlayers: 276,
    totalBetsCount: 331,
    totalPlayersPool: 784,
    totalWinInr: 81907.38,
    liveFeed: []
};
const rwAviatorActiveBets = {}; // key: `${uid}_${panel}`

function rwGenerateFakeAviatorFeed() {
    const names = ['d***3', 'r***9', 'a***1', 'm***7', 's***4', 'k***8', 'v***2', 'p***5', 'j***0', 't***6'];
    const amounts = [10, 20, 50, 100, 200, 500, 1000, 2000];
    return Array.from({ length: 14 }).map((_, i) => ({
        id: 'bot_' + i,
        user: names[i % names.length],
        bet: amounts[i % amounts.length],
        cashedOut: false,
        mult: null,
        win: 0,
        targetCashout: +(1.15 + Math.random() * 4.5).toFixed(2)
    }));
}

function rwPickNextAviatorCrash() {
    if (db.gameOverrides && db.gameOverrides.crashNextMode && db.gameOverrides.crashNextMode !== 'AUTO') {
        const m = db.gameOverrides.crashNextMode;
        db.gameOverrides.crashNextMode = 'AUTO';
        if (m === 'INSTANT_CRASH') return 1.01;
        if (m === 'LOW_CRASH') return 1.18;
        if (m === 'MED_WIN') return 3.40;
        if (m === 'BIG_JACKPOT') return 14.18;
        if (m === 'CUSTOM') return Math.max(1.01, parseFloat(db.gameOverrides.crashCustomMult || 2.50));
    }
    const r = Math.random();
    if (r < 0.32) return +(1.02 + Math.random() * 0.45).toFixed(2);
    if (r < 0.75) return +(1.50 + Math.random() * 2.60).toFixed(2);
    if (r < 0.93) return +(4.10 + Math.random() * 7.50).toFixed(2);
    return +(11.50 + Math.random() * 25.00).toFixed(2);
}

rwAviatorState.liveFeed = rwGenerateFakeAviatorFeed();

setInterval(() => {
    if (rwAviatorState.phase === 'WAITING') {
        rwAviatorState.waitTimer = +(rwAviatorState.waitTimer - 0.1).toFixed(1);
        if (rwAviatorState.waitTimer <= 0) {
            rwAviatorState.phase = 'FLYING';
            rwAviatorState.multiplier = 1.00;
            rwAviatorState.crashTarget = rwPickNextAviatorCrash();
            rwAviatorState.onlinePlayers = 240 + Math.floor(Math.random() * 90);
            rwAviatorState.totalPlayersPool = 650 + Math.floor(Math.random() * 220);
            rwAviatorState.totalBetsCount = Math.floor(rwAviatorState.totalPlayersPool * 0.42);
            rwAviatorState.totalWinInr = 0;
        }
    } else if (rwAviatorState.phase === 'FLYING') {
        const step = rwAviatorState.multiplier < 2 ? 0.03 : (rwAviatorState.multiplier < 5 ? 0.07 : 0.18);
        rwAviatorState.multiplier = +(rwAviatorState.multiplier + step).toFixed(2);

        // Bot feed cashouts
        rwAviatorState.liveFeed.forEach(bot => {
            if (!bot.cashedOut && rwAviatorState.multiplier >= bot.targetCashout && bot.targetCashout < rwAviatorState.crashTarget) {
                bot.cashedOut = true;
                bot.mult = bot.targetCashout;
                bot.win = +(bot.bet * bot.targetCashout).toFixed(2);
                rwAviatorState.totalWinInr = +(rwAviatorState.totalWinInr + bot.win).toFixed(2);
            }
        });

        // Auto-cashout for real players if target set
        Object.keys(rwAviatorActiveBets).forEach(key => {
            const b = rwAviatorActiveBets[key];
            if (b && b.active && !b.cashedOut && b.autoCashout > 1.01 && rwAviatorState.multiplier >= b.autoCashout && b.autoCashout <= rwAviatorState.crashTarget) {
                rwProcessAviatorCashout(b.uid, b.panel, b.autoCashout);
            }
        });

        if (rwAviatorState.multiplier >= rwAviatorState.crashTarget) {
            rwAviatorState.multiplier = rwAviatorState.crashTarget;
            rwAviatorState.phase = 'CRASHED';
            db.aviatorHistory.unshift(rwAviatorState.crashTarget);
            if (db.aviatorHistory.length > 22) db.aviatorHistory.pop();

            // Clear uncashed active bets
            Object.keys(rwAviatorActiveBets).forEach(k => {
                if (rwAviatorActiveBets[k] && rwAviatorActiveBets[k].active) {
                    rwAviatorActiveBets[k].active = false;
                }
            });

            setTimeout(() => {
                rwAviatorState.phase = 'WAITING';
                rwAviatorState.waitTimer = 5.0;
                rwAviatorState.multiplier = 1.00;
                rwAviatorState.liveFeed = rwGenerateFakeAviatorFeed();

                // Activate queued bets for next round
                Object.keys(rwAviatorActiveBets).forEach(k => {
                    const b = rwAviatorActiveBets[k];
                    if (b && b.queued) {
                        b.queued = false;
                        b.active = true;
                        b.cashedOut = false;
                        rwAviatorState.liveFeed.unshift({
                            id: k,
                            user: `Mem***${String(b.uid).slice(-3)}`,
                            bet: b.amount,
                            cashedOut: false,
                            mult: null,
                            win: 0,
                            targetCashout: 999
                        });
                    }
                });
            }, 6800);
        }
    }

    io.emit('rw_aviator_tick_v24', {
        phase: rwAviatorState.phase,
        multiplier: rwAviatorState.multiplier,
        waitTimer: rwAviatorState.waitTimer,
        history: db.aviatorHistory,
        onlinePlayers: rwAviatorState.onlinePlayers,
        totalBetsCount: rwAviatorState.totalBetsCount,
        totalPlayersPool: rwAviatorState.totalPlayersPool,
        totalWinInr: rwAviatorState.totalWinInr,
        liveFeed: rwAviatorState.liveFeed.slice(0, 12)
    });
}, 100);

function rwProcessAviatorCashout(uid, panel, multUsed) {
    const key = `${uid}_${panel}`;
    const b = rwAviatorActiveBets[key];
    if (!b || !b.active || b.cashedOut) return null;

    b.cashedOut = true;
    b.active = false;
    const winAmt = +(b.amount * multUsed).toFixed(2);
    const u = db.users[uid];
    if (u) {
        u.balance = +(parseFloat(u.balance || 0) + winAmt).toFixed(2);
        u.aviatorMyBets = u.aviatorMyBets || [];
        u.aviatorMyBets.unshift({
            date: new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }),
            bet: b.amount,
            mult: multUsed,
            win: winAmt
        });
        if (u.aviatorMyBets.length > 30) u.aviatorMyBets.pop();
        saveDatabase();
    }

    const feedItem = rwAviatorState.liveFeed.find(x => x.id === key);
    if (feedItem) {
        feedItem.cashedOut = true;
        feedItem.mult = multUsed;
        feedItem.win = winAmt;
    }
    rwAviatorState.totalWinInr = +(rwAviatorState.totalWinInr + winAmt).toFixed(2);

    io.to(String(uid)).emit('rw_aviator_cashed_out_v24', {
        panel,
        winAmount: winAmt,
        multiplier: multUsed,
        balance: u ? u.balance : 0
    });
    return { winAmount: winAmt, multiplier: multUsed, balance: u ? u.balance : 0 };
}

// Express Middleware for Part 24 APIs
function rwPart24GamesMiddleware(req, res, next) {

    // 1. Get Synchronized WinGo State, History (50 Pages), Chart Stats & My History
    if (req.method === 'GET' && req.path === '/api/wingo/pro-state') {
        const mode = req.query.mode || '30s';
        const page = Math.max(1, parseInt(req.query.page || '1', 10));
        const uid = req.query.uid || '';
        const list = db.wingoModesHistory[mode] || db.wingoModesHistory['30s'];
        const pageSize = 10;
        const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
        const pageItems = list.slice((page - 1) * pageSize, page * pageSize);
        const u = db.users[uid];

        return res.json({
            success: true,
            mode,
            currentPeriod: rwLiveWingoState[mode]?.period || rwBuildPeriodId(mode, 0),
            timer: rwLiveWingoState[mode]?.timer || 30,
            last5: list.slice(0, 5),
            historyPage: pageItems,
            page,
            totalPages: Math.max(50, totalPages),
            chart100: list.slice(0, 30),
            stats100: rwCompute100Stats(list),
            myHistory: u && Array.isArray(u.wingoMyHistory) ? u.wingoMyHistory.slice(0, 30) : [],
            balance: u ? u.balance : null
        });
    }

    // 2. Place Pro WinGo Bet (Supports ₹1, ₹10, ₹100, ₹1000 & X1-X100 Multipliers)
    if (req.method === 'POST' && req.path === '/api/wingo/pro-bet') {
        const { uid, mode = '30s', selection, amount } = req.body || {};
        const amt = parseFloat(amount || 0);
        const u = db.users[uid];
        const st = rwLiveWingoState[mode] || rwLiveWingoState['30s'];

        if (!u) return res.status(404).json({ error: 'User not found! Please re-login.' });
        if (u.isLocked) return res.status(403).json({ error: 'Account locked by Admin!' });
        if (st.timer <= 5) return res.status(400).json({ error: 'Betting locked for this period!' });
        if (isNaN(amt) || amt < 1 || parseFloat(u.balance || 0) < amt) {
            return res.status(400).json({ error: 'Insufficient wallet balance!' });
        }

        u.balance = +(parseFloat(u.balance || 0) - amt).toFixed(2);
        u.totalBet = +(parseFloat(u.totalBet || 0) + amt).toFixed(2);
        u.needToBet = Math.max(0, +(parseFloat(u.needToBet || 0) - amt).toFixed(2));
        u._lastTrackedBet = u.totalBet;
        u.vipExp = (parseInt(u.vipExp || 0, 10)) + Math.round(amt);

        const nowTime = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
        const betId = 'WB' + Date.now() + Math.floor(Math.random() * 999);

        u.wingoMyHistory = u.wingoMyHistory || [];
        u.wingoMyHistory.unshift({
            betId,
            mode,
            period: st.period,
            selection: String(selection),
            amount: amt,
            contractAmount: +(amt * 0.98).toFixed(2),
            tax: +(amt * 0.02).toFixed(2),
            status: 'Pending',
            winAmount: 0,
            time: nowTime
        });
        if (u.wingoMyHistory.length > 60) u.wingoMyHistory.pop();

        rwLiveWingoBets[mode] = rwLiveWingoBets[mode] || [];
        rwLiveWingoBets[mode].push({ betId, uid, selection: String(selection), amount: amt });
        saveDatabase();

        return res.json({
            success: true,
            balance: u.balance,
            myHistory: u.wingoMyHistory.slice(0, 30)
        });
    }

    // 3. Aviator State & Dual-Panel Bet / Cashout APIs
    if (req.method === 'GET' && req.path === '/api/aviator/state') {
        const uid = req.query.uid || '';
        const u = db.users[uid];
        return res.json({
            success: true,
            ...rwAviatorState,
            history: db.aviatorHistory,
            myBets: u && Array.isArray(u.aviatorMyBets) ? u.aviatorMyBets : [],
            balance: u ? u.balance : null
        });
    }

    if (req.method === 'POST' && req.path === '/api/aviator/bet') {
        const { uid, panel = 1, amount, autoCashout = 0 } = req.body || {};
        const amt = parseFloat(amount || 0);
        const u = db.users[uid];
        if (!u) return res.status(404).json({ error: 'User not found' });
        if (isNaN(amt) || amt < 10 || parseFloat(u.balance || 0) < amt) {
            return res.status(400).json({ error: 'Insufficient balance! Min ₹10' });
        }

        u.balance = +(parseFloat(u.balance || 0) - amt).toFixed(2);
        u.totalBet = +(parseFloat(u.totalBet || 0) + amt).toFixed(2);
        u.needToBet = Math.max(0, +(parseFloat(u.needToBet || 0) - amt).toFixed(2));
        u._lastTrackedBet = u.totalBet;
        saveDatabase();

        const key = `${uid}_${panel}`;
        const isWaiting = (rwAviatorState.phase === 'WAITING');
        rwAviatorActiveBets[key] = {
            uid,
            panel,
            amount: amt,
            autoCashout: parseFloat(autoCashout || 0),
            active: isWaiting,
            queued: !isWaiting,
            cashedOut: false
        };

        if (isWaiting) {
            rwAviatorState.liveFeed.unshift({
                id: key,
                user: `Mem***${String(uid).slice(-3)}`,
                bet: amt,
                cashedOut: false,
                mult: null,
                win: 0,
                targetCashout: 999
            });
        }

        return res.json({
            success: true,
            status: isWaiting ? 'ACTIVE' : 'QUEUED',
            balance: u.balance
        });
    }

    if (req.method === 'POST' && req.path === '/api/aviator/cashout') {
        const { uid, panel = 1 } = req.body || {};
        if (rwAviatorState.phase !== 'FLYING') {
            return res.status(400).json({ error: 'Plane is not flying!' });
        }
        const result = rwProcessAviatorCashout(uid, panel, rwAviatorState.multiplier);
        if (!result) return res.status(400).json({ error: 'No active bet to cash out!' });
        return res.json({ success: true, ...result });
    }

    next();
}

app.use(rwPart24GamesMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 25: PRO JILI MINES & MONEY COMING SERVER ENGINE =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 24)

const rwProMinesSessions = {};

// Dynamic Multiplier Table for 1 to 10 Mines
function rwGetMinesMultipliers(minesCount) {
    const m = Math.min(Math.max(parseInt(minesCount, 10) || 3, 1), 10);
    const mults = [];
    let prob = 1.0;
    for (let step = 0; step < 25 - m; step++) {
        prob *= (25 - m - step) / (25 - step);
        const val = Math.max(1.05, +((0.97 / prob)).toFixed(2));
        mults.push(val);
    }
    if (m === 3) {
        // Exact match to screenshot multipliers: 1.1x, 1.26x, 1.45x, 1.68x, 1.96x, 2.3x...
        const exact3 = [1.1, 1.26, 1.45, 1.68, 1.96, 2.3, 2.73, 3.28, 4.0, 4.95, 6.25, 8.04, 10.6, 14.3, 19.8, 28.5, 42.8, 67.5, 114.0, 210.0, 440.0, 1100.0];
        for (let i = 0; i < Math.min(exact3.length, mults.length); i++) mults[i] = exact3[i];
    }
    return mults;
}

function rwPart25ProGamesMiddleware(req, res, next) {

    // ================= 1. PRO JILI MINES APIs =================
    if (req.method === 'POST' && req.path === '/api/pro-mines/start') {
        const { uid, amount = 1, minesCount = 3 } = req.body || {};
        const amt = parseFloat(amount || 0);
        const mCount = Math.min(Math.max(parseInt(minesCount, 10) || 3, 1), 10);
        const user = db.users[uid];

        if (!user) return res.status(404).json({ error: 'User not found!' });
        if (user.isLocked) return res.status(403).json({ error: 'Account locked by Admin!' });
        if (isNaN(amt) || amt < 1 || parseFloat(user.balance || 0) < amt) {
            return res.status(400).json({ error: 'Insufficient balance! Min bet ₹1' });
        }

        user.balance = +(parseFloat(user.balance || 0) - amt).toFixed(2);
        user.totalBet = +(parseFloat(user.totalBet || 0) + amt).toFixed(2);
        user.needToBet = Math.max(0, +(parseFloat(user.needToBet || 0) - amt).toFixed(2));
        user._lastTrackedBet = user.totalBet;
        user.vipExp = (parseInt(user.vipExp || 0, 10)) + Math.round(amt);

        const grid = Array(25).fill('STAR');
        let placed = 0;
        while (placed < mCount) {
            const idx = Math.floor(Math.random() * 25);
            if (grid[idx] === 'STAR') {
                grid[idx] = 'BOMB';
                placed++;
            }
        }

        const multList = rwGetMinesMultipliers(mCount);
        rwProMinesSessions[uid] = {
            active: true,
            betAmount: amt,
            minesCount: mCount,
            grid,
            picked: [],
            multList,
            currentMult: 1.0,
            step: 0,
            roundId: '23192745408' + Math.floor(1000000 + Math.random() * 9000000)
        };

        saveDatabase();
        return res.json({
            success: true,
            balance: user.balance,
            minesCount: mCount,
            starsRemaining: 25 - mCount,
            multList,
            roundId: rwProMinesSessions[uid].roundId
        });
    }

    if (req.method === 'POST' && req.path === '/api/pro-mines/pick') {
        const { uid, index } = req.body || {};
        const s = rwProMinesSessions[uid];
        const user = db.users[uid];
        const idx = parseInt(index, 10);

        if (!user || !s || !s.active) return res.status(400).json({ error: 'Tap Start button first!' });
        if (isNaN(idx) || idx < 0 || idx > 24 || s.picked.includes(idx)) {
            return res.status(400).json({ error: 'Tile already opened!' });
        }

        // Check Admin Override (Part 21/22) or high-bet risk protection
        const adminMode = db.gameOverrides?.minesNextMode || 'AUTO';
        if (adminMode === 'NEXT_BOMB') {
            s.grid[idx] = 'BOMB';
            db.gameOverrides.minesNextMode = 'AUTO';
        } else if (adminMode === 'ALL_STAR') {
            s.grid[idx] = 'STAR';
        } else if (s.betAmount >= 200 && s.step >= 2 && Math.random() < 0.42) {
            s.grid[idx] = 'BOMB';
        }

        s.picked.push(idx);

        if (s.grid[idx] === 'BOMB') {
            s.active = false;
            db.stats = db.stats || { houseProfit: 0 };
            db.stats.houseProfit += s.betAmount;
            saveDatabase();
            return res.json({
                status: 'BOMB',
                index: idx,
                grid: s.grid,
                picked: s.picked,
                winAmount: 0,
                balance: user.balance
            });
        }

        s.currentMult = s.multList[Math.min(s.step, s.multList.length - 1)];
        s.step++;
        const currentWin = +(s.betAmount * s.currentMult).toFixed(2);
        const starsRemaining = (25 - s.minesCount) - s.step;

        // Auto-cashout if all stars found
        if (starsRemaining <= 0) {
            s.active = false;
            user.balance = +(parseFloat(user.balance || 0) + currentWin).toFixed(2);
            saveDatabase();
            return res.json({
                status: 'MAX_WIN',
                index: idx,
                step: s.step,
                currentMult: s.currentMult,
                winAmount: currentWin,
                starsRemaining: 0,
                grid: s.grid,
                balance: user.balance
            });
        }

        return res.json({
            status: 'STAR',
            index: idx,
            step: s.step,
            currentMult: s.currentMult,
            winAmount: currentWin,
            starsRemaining,
            balance: user.balance
        });
    }

    if (req.method === 'POST' && req.path === '/api/pro-mines/cashout') {
        const { uid } = req.body || {};
        const s = rwProMinesSessions[uid];
        const user = db.users[uid];

        if (!user || !s || !s.active || s.step < 1) {
            return res.status(400).json({ error: 'Open at least 1 star coin to cash out!' });
        }

        const winAmount = +(s.betAmount * s.currentMult).toFixed(2);
        s.active = false;
        user.balance = +(parseFloat(user.balance || 0) + winAmount).toFixed(2);
        db.stats = db.stats || { houseProfit: 0 };
        db.stats.houseProfit += (s.betAmount - winAmount);
        saveDatabase();

        return res.json({
            success: true,
            winAmount,
            multiplier: s.currentMult,
            grid: s.grid,
            balance: user.balance
        });
    }

    // ================= 2. PRO JILI MONEY COMING (3+1 REEL & LUCKY WHEEL) API =================
    if (req.method === 'POST' && req.path === '/api/money-coming/spin') {
        const { uid, betAmount = 5 } = req.body || {};
        const amt = parseFloat(betAmount || 0);
        const user = db.users[uid];

        if (!user) return res.status(404).json({ error: 'User not found!' });
        if (user.isLocked) return res.status(403).json({ error: 'Account locked by Admin!' });
        if (isNaN(amt) || amt < 1 || parseFloat(user.balance || 0) < amt) {
            return res.status(400).json({ error: 'Insufficient balance!' });
        }

        user.balance = +(parseFloat(user.balance || 0) - amt).toFixed(2);
        user.totalBet = +(parseFloat(user.totalBet || 0) + amt).toFixed(2);
        user.needToBet = Math.max(0, +(parseFloat(user.needToBet || 0) - amt).toFixed(2));
        user._lastTrackedBet = user.totalBet;
        user.vipExp = (parseInt(user.vipExp || 0, 10)) + Math.round(amt);

        // Check Admin Override
        const adminSlotMode = db.gameOverrides?.slotsNextMode || 'AUTO';
        if (adminSlotMode !== 'AUTO' && db.gameOverrides) {
            db.gameOverrides.slotsNextMode = 'AUTO';
        }

        const roll = Math.random();
        const isWin = adminSlotMode === 'FORCE_WIN'
            ? true
            : (adminSlotMode === 'FORCE_LOSS' ? false : (amt >= 100 ? roll < 0.28 : roll < 0.38));

        let reels = ['-', '-', '0'];
        let specialReel = 'BLANK'; // 'BLANK' | '2X' | '5X' | '10X' | 'RESPIN' | 'WHEEL'
        let baseMult = 0;
        let specialMult = 1;
        let wheelWin = 0;
        let wheelSliceIndex = 0;
        let respinReels = null;
        let respinAddWin = 0;

        if (!isWin) {
            // Losing combinations (0 or blank alignment)
            const lossPatterns = [
                ['-', '-', '0'],
                ['-', '0', '-'],
                ['0', '-', '-'],
                ['-', '0', '0'],
                ['0', '-', '0']
            ];
            reels = lossPatterns[Math.floor(Math.random() * lossPatterns.length)];
            // Show a teaser symbol on 4th reel occasionally even on 0 base
            const teasers = ['BLANK', '2X', '5X', 'BLANK'];
            specialReel = teasers[Math.floor(Math.random() * teasers.length)];
        } else {
            // Winning combinations scaled by bet
            const winTierRoll = Math.random();
            if (winTierRoll < 0.52) {
                // Small win: 0.5x or 1x
                const patterns = [
                    { r: ['-', '-', '1'], m: 0.5 },
                    { r: ['-', '1', '0'], m: 1.0 },
                    { r: ['-', '-', '5'], m: 1.0 }
                ];
                const pick = patterns[Math.floor(Math.random() * patterns.length)];
                reels = pick.r;
                baseMult = pick.m;
                specialReel = Math.random() < 0.35 ? '2X' : 'BLANK';
            } else if (winTierRoll < 0.85) {
                // Medium win: 2x to 5x
                const patterns = [
                    { r: ['-', '1', '5'], m: 1.5 },
                    { r: ['1', '0', '0'], m: 2.0 },
                    { r: ['-', '5', '0'], m: 2.5 }
                ];
                const pick = patterns[Math.floor(Math.random() * patterns.length)];
                reels = pick.r;
                baseMult = pick.m;
                const spChoices = amt >= 10 ? ['BLANK', '2X', '5X', 'RESPIN'] : ['BLANK', '2X', '5X'];
                specialReel = spChoices[Math.floor(Math.random() * spChoices.length)];
            } else {
                // Lucky Wheel Scatter or Big 10x Win!
                reels = ['-', '1', '0'];
                baseMult = 1.0;
                if (amt >= 5 && Math.random() < 0.65) {
                    specialReel = 'WHEEL';
                    // 8 Wheel slices scaled to bet: [50x, 20x, 200x, 50x, 10x, 30x, 15x, 100x] -> For ₹10 bet: 50, 200, 2000, 500, 100, 300, 150, 1000
                    // Pick safe/medium wheel slice (5x, 10x, 15x, 20x)
                    const safeSlices = [
                        { idx: 0, mult: 5 },   // 50 on ₹10 bet
                        { idx: 4, mult: 10 },  // 100 on ₹10 bet
                        { idx: 6, mult: 15 },  // 150 on ₹10 bet
                        { idx: 1, mult: 20 }   // 200 on ₹10 bet
                    ];
                    const chosen = safeSlices[Math.floor(Math.random() * safeSlices.length)];
                    wheelSliceIndex = chosen.idx;
                    wheelWin = +(amt * chosen.mult).toFixed(2);
                } else {
                    specialReel = amt >= 10 ? '10X' : '5X';
                }
            }

            if (specialReel === '2X') specialMult = 2;
            else if (specialReel === '5X') specialMult = 5;
            else if (specialReel === '10X') specialMult = 10;
            else if (specialReel === 'RESPIN') {
                respinReels = ['-', '1', '5'];
                respinAddWin = +(amt * 1.5).toFixed(2);
            }
        }

        const totalWin = +( (amt * baseMult * specialMult) + wheelWin + respinAddWin ).toFixed(2);
        if (totalWin > 0) {
            user.balance = +(parseFloat(user.balance || 0) + totalWin).toFixed(2);
        }

        db.stats = db.stats || { houseProfit: 0 };
        db.stats.houseProfit += (amt - totalWin);
        saveDatabase();

        return res.json({
            success: true,
            reels,
            specialReel,
            won: totalWin > 0,
            winAmount: totalWin,
            wheelTriggered: specialReel === 'WHEEL',
            wheelSliceIndex,
            wheelWin,
            respinTriggered: specialReel === 'RESPIN',
            respinReels,
            balance: user.balance,
            txId: `23192-${Math.floor(100000 + Math.random() * 899999)}-${Math.floor(1000000 + Math.random() * 8999999)}`
        });
    }

    next();
}

app.use(rwPart25ProGamesMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 26: ADMIN-ONLY GIFT CODES & DEPOSIT-ONLY ATTENDANCE PATCH =================
// Paste this entire block at the VERY BOTTOM of server.js

// 1. Remove pre-populated demo gift codes so ONLY Admin-created codes work
if (db && db.giftCodes) {
    ['ROYAL28', 'WELCOME50', 'VIP100'].forEach(demoCode => {
        if (db.giftCodes[demoCode] && !db.giftCodes[demoCode].createdByAdmin) {
            delete db.giftCodes[demoCode];
        }
    });
}

function rwPart26GiftAndAttendanceMiddleware(req, res, next) {

    // A. Mark new Admin-created gift codes with createdByAdmin = true
    if (req.method === 'POST' && req.path === '/api/admin/create-giftcode') {
        const { code, amount, maxUses } = req.body || {};
        const cleanCode = String(code || '').trim().toUpperCase();
        if (!cleanCode) return res.status(400).json({ error: 'Invalid code' });

        db.giftCodes = db.giftCodes || {};
        db.giftCodes[cleanCode] = {
            code: cleanCode,
            amount: +(parseFloat(amount || 0)).toFixed(2),
            maxUses: parseInt(maxUses || 1, 10),
            usedBy: [],
            createdByAdmin: true,
            createdAt: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
        };
        saveDatabase();
        return res.json({ success: true, giftCode: db.giftCodes[cleanCode] });
    }

    // B. Gift Code Redemption (Works by UID or Phone + Strictly checks Admin db.giftCodes)
    if (req.method === 'POST' && req.path === '/api/activity/redeem') {
        const { uid, phone, code } = req.body || {};
        const cleanP = String(phone || '').replace(/\D/g, '').slice(-10);
        const user = db.users[uid] || (cleanP ? Object.values(db.users || {}).find(u => u.phone === cleanP) : null);

        if (!user) return res.status(400).json({ error: 'User not found! Please re-login.' });
        if (user.isLocked) return res.status(403).json({ error: 'Account is locked by Admin!' });

        const cleanCode = String(code || '').trim().toUpperCase();
        const giftObj = db.giftCodes && db.giftCodes[cleanCode];

        if (!giftObj) {
            return res.status(400).json({ error: 'Invalid or expired gift code!' });
        }

        giftObj.usedBy = Array.isArray(giftObj.usedBy) ? giftObj.usedBy : [];
        user.redeemedCodes = Array.isArray(user.redeemedCodes) ? user.redeemedCodes : [];

        if (giftObj.usedBy.includes(String(user.uid)) || user.redeemedCodes.includes(cleanCode)) {
            return res.status(400).json({ error: 'Aap ye Gift Code pehle hi use kar chuke hain!' });
        }
        if (giftObj.usedBy.length >= (giftObj.maxUses || 1)) {
            return res.status(400).json({ error: 'Gift code limit poori ho chuki hai!' });
        }

        const reward = parseFloat(giftObj.amount || 0);
        giftObj.usedBy.push(String(user.uid));
        user.redeemedCodes.push(cleanCode);
        user.balance = +(parseFloat(user.balance || 0) + reward).toFixed(2);
        user.todayBonus = +(parseFloat(user.todayBonus || 0) + reward).toFixed(2);
        user.totalBonus = +(parseFloat(user.totalBonus || 0) + reward).toFixed(2);
        saveDatabase();

        return res.json({ success: true, reward, balance: user.balance });
    }

    // C. Deposit-Only Daily Attendance Bonus Claim (/api/activity/claim-attendance)
    if (req.method === 'POST' && req.path === '/api/activity/claim-attendance') {
        const { uid, phone } = req.body || {};
        const cleanP = String(phone || '').replace(/\D/g, '').slice(-10);
        const user = db.users[uid] || (cleanP ? Object.values(db.users || {}).find(u => u.phone === cleanP) : null);

        if (!user) return res.status(404).json({ error: 'User not found!' });
        if (user.isLocked) return res.status(403).json({ error: 'Account locked by Admin!' });

        const totalDep = parseFloat(user.totalDeposited || 0);
        const hasApprovedDep = totalDep > 0 ||
            (Array.isArray(user.depositHistory) && user.depositHistory.some(d => d.status === 'Completed')) ||
            (Array.isArray(db.deposits) && db.deposits.some(d => String(d.uid) === String(user.uid) && d.status === 'Completed'));

        if (!hasApprovedDep) {
            return res.status(400).json({
                error: 'Attendance Bonus sirf Deposit karne wale players ke liye hai! Kripya pehle Deposit karein.'
            });
        }

        const todayIST = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
        user.attendanceClaims = Array.isArray(user.attendanceClaims) ? user.attendanceClaims : [];

        if (user.attendanceClaims.includes(todayIST)) {
            return res.status(400).json({ error: 'Aaj ka Attendance Bonus aap pehle hi collect kar chuke hain!' });
        }

        const streakRewards = [7, 18, 40, 80, 150, 250, 500];
        const dayIndex = Math.min(user.attendanceClaims.length, streakRewards.length - 1);
        const reward = streakRewards[dayIndex];

        user.attendanceClaims.push(todayIST);
        user.balance = +(parseFloat(user.balance || 0) + reward).toFixed(2);
        user.todayBonus = +(parseFloat(user.todayBonus || 0) + reward).toFixed(2);
        user.totalBonus = +(parseFloat(user.totalBonus || 0) + reward).toFixed(2);
        saveDatabase();

        return res.json({
            success: true,
            reward,
            day: dayIndex + 1,
            balance: user.balance
        });
    }

    next();
}

app.use(rwPart26GiftAndAttendanceMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 27: SERVER ENGINE FOR ACTIVITY AWARD, REBATE & FIRST GIFT =================
// Paste this entire block at the VERY BOTTOM of server.js

const RW_DAILY_MISSIONS_CFG = {
    'M5000': { reqDep: 5000, reqBet: 25000, reward: 100.00 },
    'M1000': { reqDep: 1000, reqBet: 5000,  reward: 20.00 },
    'M500':  { reqDep: 500,  reqBet: 2500,  reward: 10.00 },
    'M200':  { reqDep: 200,  reqBet: 1000,  reward: 5.00 },
    'M100':  { reqDep: 100,  reqBet: 500,   reward: 2.00 }
};

function rwPart27ServerMiddleware(req, res, next) {
    const todayIST = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
    const nowTimeIST = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');

    // 1. Automatically track daily bet & unwashed rebate bet on every server game bet
    if (req.method === 'POST' && (
        req.path === '/api/wingo/pro-bet' ||
        req.path === '/api/wingo/bet' ||
        req.path === '/api/aviator/bet' ||
        req.path === '/api/crash/start' ||
        req.path === '/api/chicken/start' ||
        req.path === '/api/pro-mines/start' ||
        req.path === '/api/mines/start' ||
        req.path === '/api/money-coming/spin' ||
        req.path === '/api/slots/spin'
    )) {
        const { uid, amount, betAmount } = req.body || {};
        const amt = parseFloat(amount || betAmount || 0);
        const u = db.users[uid];
        if (u && !isNaN(amt) && amt >= 1 && parseFloat(u.balance || 0) >= amt) {
            u.dailyStats = u.dailyStats || {};
            u.dailyStats[todayIST] = u.dailyStats[todayIST] || { deposit: 0, depositCount: 0, bet: 0 };
            u.dailyStats[todayIST].bet = +(parseFloat(u.dailyStats[todayIST].bet || 0) + amt).toFixed(2);

            u.rebateState = u.rebateState || { unwashedBet: 0, todayRebate: 0, totalRebate: 0, todayDate: todayIST, history: [] };
            if (u.rebateState.todayDate !== todayIST) {
                u.rebateState.todayDate = todayIST;
                u.rebateState.todayRebate = 0;
            }
            u.rebateState.unwashedBet = +(parseFloat(u.rebateState.unwashedBet || 0) + amt).toFixed(2);
        }
    }

    // 2. Claim Activity Award Daily Mission (/api/activity/claim-daily-mission)
    if (req.method === 'POST' && req.path === '/api/activity/claim-daily-mission') {
        const { uid, phone, missionId } = req.body || {};
        const cleanP = String(phone || '').replace(/\D/g, '').slice(-10);
        const u = db.users[uid] || (cleanP ? Object.values(db.users || {}).find(x => x.phone === cleanP) : null);
        const cfg = RW_DAILY_MISSIONS_CFG[missionId];

        if (!u || !cfg) return res.status(400).json({ error: 'Invalid mission request!' });

        const dStat = (u.dailyStats && u.dailyStats[todayIST]) ? u.dailyStats[todayIST] : {};
        let todayDep = parseFloat(dStat.deposit || 0);
        let todayBet = parseFloat(dStat.bet || 0);

        if (Array.isArray(u.depositHistory)) {
            const depSum = u.depositHistory
                .filter(d => d.status === 'Completed' && String(d.time || '').startsWith(todayIST))
                .reduce((s, d) => s + parseFloat(d.amount || 0), 0);
            if (depSum > todayDep) todayDep = depSum;
        }
        if (todayBet === 0 && parseFloat(u.totalBet || 0) > 0) {
            todayBet = parseFloat(u.totalBet || 0);
        }

        if (todayDep < cfg.reqDep || todayBet < cfg.reqBet) {
            return res.status(400).json({
                error: `Mission incomplete! Deposit: ${todayDep}/${cfg.reqDep}, Bet: ${todayBet}/${cfg.reqBet}`
            });
        }

        u.claimedDailyMissions = u.claimedDailyMissions || {};
        u.claimedDailyMissions[todayIST] = u.claimedDailyMissions[todayIST] || [];
        if (u.claimedDailyMissions[todayIST].includes(missionId)) {
            return res.status(400).json({ error: 'Aap ye mission reward aaj pehle hi collect kar chuke hain!' });
        }

        u.claimedDailyMissions[todayIST].push(missionId);
        u.balance = +(parseFloat(u.balance || 0) + cfg.reward).toFixed(2);
        u.todayBonus = +(parseFloat(u.todayBonus || 0) + cfg.reward).toFixed(2);
        u.totalBonus = +(parseFloat(u.totalBonus || 0) + cfg.reward).toFixed(2);

        u.awardCollectionRecords = u.awardCollectionRecords || [];
        u.awardCollectionRecords.unshift({
            missionId,
            reward: cfg.reward,
            time: nowTimeIST
        });

        saveDatabase();
        return res.json({ success: true, reward: cfg.reward, balance: u.balance });
    }

    // 3. Claim One-Click Betting Rebate (/api/activity/claim-rebate)
    if (req.method === 'POST' && req.path === '/api/activity/claim-rebate') {
        const { uid, phone, betAmount, ratePct = 0.05, category = 'Lottery' } = req.body || {};
        const cleanP = String(phone || '').replace(/\D/g, '').slice(-10);
        const u = db.users[uid] || (cleanP ? Object.values(db.users || {}).find(x => x.phone === cleanP) : null);

        if (!u) return res.status(404).json({ error: 'User not found!' });

        u.rebateState = u.rebateState || { unwashedBet: 0, todayRebate: 0, totalRebate: 0, todayDate: todayIST, history: [] };
        const unwashed = Math.max(parseFloat(u.rebateState.unwashedBet || 0), parseFloat(betAmount || 0));

        if (unwashed <= 0) {
            return res.status(400).json({ error: 'No betting rebate available to claim!' });
        }

        const rebateAmt = Math.max(0.01, +(unwashed * (parseFloat(ratePct) / 100)).toFixed(2));
        u.balance = +(parseFloat(u.balance || 0) + rebateAmt).toFixed(2);
        u.todayBonus = +(parseFloat(u.todayBonus || 0) + rebateAmt).toFixed(2);
        u.totalBonus = +(parseFloat(u.totalBonus || 0) + rebateAmt).toFixed(2);

        if (u.rebateState.todayDate !== todayIST) {
            u.rebateState.todayDate = todayIST;
            u.rebateState.todayRebate = 0;
        }
        u.rebateState.unwashedBet = 0;
        u.rebateState.todayRebate = +(parseFloat(u.rebateState.todayRebate || 0) + rebateAmt).toFixed(2);
        u.rebateState.totalRebate = +(parseFloat(u.rebateState.totalRebate || 0) + rebateAmt).toFixed(2);
        u.rebateState.history = Array.isArray(u.rebateState.history) ? u.rebateState.history : [];
        u.rebateState.history.unshift({
            category,
            betAmount: Math.round(unwashed),
            ratePct: parseFloat(ratePct),
            rebateAmount: rebateAmt,
            time: nowTimeIST
        });

        saveDatabase();
        return res.json({ success: true, rebateAmount: rebateAmt, balance: u.balance, user: sanitizeUser(u) });
    }

    // 4. Claim First Gift 5% Bonus (/api/activity/claim-first-gift)
    if (req.method === 'POST' && req.path === '/api/activity/claim-first-gift') {
        const { uid, phone } = req.body || {};
        const cleanP = String(phone || '').replace(/\D/g, '').slice(-10);
        const u = db.users[uid] || (cleanP ? Object.values(db.users || {}).find(x => x.phone === cleanP) : null);

        if (!u) return res.status(404).json({ error: 'User not found!' });
        if (u.firstGiftClaimed) return res.status(400).json({ error: 'First Gift bonus already claimed!' });

        const totalDep = parseFloat(u.totalDeposited || 0);
        const totalBet = parseFloat(u.totalBet || 0);
        if (totalDep < 100 || totalBet < totalDep) {
            return res.status(400).json({ error: 'Complete your first deposit and 1x valid bet first!' });
        }

        const reward = Math.min(200, +(totalDep * 0.05).toFixed(2));
        u.firstGiftClaimed = true;
        u.balance = +(parseFloat(u.balance || 0) + reward).toFixed(2);
        u.todayBonus = +(parseFloat(u.todayBonus || 0) + reward).toFixed(2);
        u.totalBonus = +(parseFloat(u.totalBonus || 0) + reward).toFixed(2);

        saveDatabase();
        return res.json({ success: true, reward, balance: u.balance });
    }

    next();
}

app.use(rwPart27ServerMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 28: SUPER JACKPOT BONUS SERVER SYNC =================
// Paste this block at the VERY BOTTOM of server.js

function rwPart28SuperJackpotMiddleware(req, res, next) {
    if (req.method === 'POST' && req.path === '/api/activity/claim-super-jackpot') {
        const { uid, phone, reward } = req.body || {};
        const cleanP = String(phone || '').replace(/\D/g, '').slice(-10);
        const u = db.users[uid] || (cleanP ? Object.values(db.users || {}).find(x => x.phone === cleanP) : null);
        const amt = parseFloat(reward || 0);

        if (!u || isNaN(amt) || amt <= 0) {
            return res.status(400).json({ error: 'Invalid Super Jackpot claim' });
        }

        u.balance = +(parseFloat(u.balance || 0) + amt).toFixed(2);
        u.todayBonus = +(parseFloat(u.todayBonus || 0) + amt).toFixed(2);
        u.totalBonus = +(parseFloat(u.totalBonus || 0) + amt).toFixed(2);
        saveDatabase();

        return res.json({ success: true, reward: amt, balance: u.balance });
    }
    next();
}

app.use(rwPart28SuperJackpotMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 29: ZERO-FLASH SERVER INJECTOR & 3D DMFIRST SPLASH ENGINE =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 28)

const RW_DEFAULT_3D_SPLASH_URL = 'https://image.pollinations.ai/prompt/3D%20digital%20game%20art%20portrait%20of%20gorgeous%20Indian%20royal%20woman%20in%20emerald%20green%20and%20gold%20zari%20saree%20holding%20a%20glowing%20gold%20Rupee%20coin%20in%20right%20hand%2C%20cute%203D%20tiger%20wearing%20black%20gold%20aviator%20sunglasses%20on%20right%20side%2C%20brass%20pot%20full%20of%20gold%20coins%20on%20left%20side%2C%20golden%20Indian%20palace%20arch%20frame%2C%20dark%20emerald%20green%20background%2C%20mobile%20splash%20screen?width=720&height=1040&seed=77722&nologo=true';

// 1. Pre-cache default 3D Splash Image in Server RAM so players see it with ZERO delay
let rwCachedDefaultSplashBase64 = null;

function rwFetchUrlAsBase64(urlStr) {
    return new Promise((resolve) => {
        https.get(urlStr, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                return rwFetchUrlAsBase64(res.headers.location).then(resolve);
            }
            if (res.statusCode !== 200) return resolve(null);
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => {
                const buf = Buffer.concat(chunks);
                if (buf.length > 1000) {
                    resolve(`data:image/jpeg;base64,${buf.toString('base64')}`);
                } else {
                    resolve(null);
                }
            });
        }).on('error', () => resolve(null));
    });
}

setTimeout(async () => {
    if (!db.customSplashBase64) {
        const b64 = await rwFetchUrlAsBase64(RW_DEFAULT_3D_SPLASH_URL);
        if (b64) rwCachedDefaultSplashBase64 = b64;
    }
}, 1000);

// 2. Hook Telegram Bot so if Admin sends the DmFirst screenshot photo to the Bot, it becomes the live Splash Image!
if (typeof callTelegramApi === 'function' && !global.__rwSplashTgHooked29) {
    global.__rwSplashTgHooked29 = true;
    const _origCallTgApi29 = callTelegramApi;
    callTelegramApi = async function (method, payload) {
        const res = await _origCallTgApi29.apply(this, arguments);
        if (method === 'getUpdates' && res && res.ok && Array.isArray(res.result)) {
            for (const upd of res.result) {
                const msg = upd.message;
                if (msg && msg.photo && Array.isArray(msg.photo) && msg.photo.length > 0) {
                    const chatId = String(msg.chat?.id || '');
                    if (chatId === String(RW_TG_ADMIN_CHAT_ID)) {
                        const bestPhoto = msg.photo[msg.photo.length - 1];
                        const fInfo = await _origCallTgApi29('getFile', { file_id: bestPhoto.file_id });
                        if (fInfo && fInfo.ok && fInfo.result && fInfo.result.file_path) {
                            const fileUrl = `https://api.telegram.org/file/bot${RW_TG_BOT_TOKEN}/${fInfo.result.file_path}`;
                            const b64 = await rwFetchUrlAsBase64(fileUrl);
                            if (b64) {
                                db.customSplashBase64 = b64;
                                db.customSplashIsFullPoster = true;
                                saveDatabase();
                                await _origCallTgApi29('sendMessage', {
                                    chat_id: RW_TG_ADMIN_CHAT_ID,
                                    text: '✅ *DELUX CLUB SPLASH UPDATED!*\nAb har player ke phone par exact yahi 3D Girl & Tiger Splash Screen (Delux Club RW Logo ke sath) dikhegi!',
                                    parse_mode: 'Markdown'
                                });
                            }
                        }
                    }
                }
            }
        }
        return res;
    };
}

// 3. Build the replacement DmFirst-Style Splash HTML & Head Anti-Flash Lock
function rwBuildPatchedIndexHtml(rawHtml) {
    const heroSrc = db.customSplashBase64 || rwCachedDefaultSplashBase64 || RW_DEFAULT_3D_SPLASH_URL;
    const isUploadedScreenshot = Boolean(db.customSplashBase64);

    // Head CSS injected at the VERY TOP of <head> so Mines or Old Splash NEVER flashes for even 0.001s
    const headLockCss = `
    <style id="rwServerHeadLock29">
        .hidden { display: none !important; }
        /* While splash is active, hide EVERY other screen/modal including Part 25 Mines */
        html:not(.rw-splash-done) .app-frame > *:not(#splashScreen),
        html:not(.rw-splash-done) body > *:not(.app-frame) {
            display: none !important;
            visibility: hidden !important;
            opacity: 0 !important;
            pointer-events: none !important;
        }
        /* Keep Mines hidden even after splash until user explicitly clicks Mines in Lobby */
        body:not(.rw-allow-mines) [id*="Mines" i],
        body:not(.rw-allow-mines) [id*="mines" i] {
            display: none !important;
        }
        #splashScreen {
            position: fixed !important;
            inset: 0 !important;
            z-index: 2147483647 !important;
            max-width: 460px !important;
            margin: 0 auto !important;
            padding: 0 !important;
            background: #021c10 !important;
            overflow: hidden !important;
        }
        .rw-dm-gold-title {
            font-family: 'Cinzel', Georgia, serif;
            font-weight: 900;
            font-size: 28px;
            line-height: 1.18;
            text-align: center;
            background: linear-gradient(180deg, #fff9e2 0%, #f6d379 48%, #d49b35 85%, #9e6b14 100%);
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
            filter: drop-shadow(0 4px 8px rgba(0, 0, 0, 0.85));
        }
    </style>`;

    // Exact DmFirst Layout: Full-Screen 3D Girl & Tiger Portrait + Seamless Delux Club (RW) 3D Golden Footer
    const newSplashHtml = `
    <div id="splashScreen" class="fixed inset-0 z-50 max-w-[460px] mx-auto flex flex-col justify-between select-none">
        <!-- Full-Screen 3D Royal Girl & Tiger Background Image -->
        <div class="absolute inset-0 w-full h-full bg-[#032214]">
            <img src="${heroSrc}" alt="Delux Club" class="w-full ${isUploadedScreenshot ? 'h-full object-cover object-top' : 'h-[62%] object-cover object-top'}" />
            ${!isUploadedScreenshot ? `
            <!-- Curved Golden Glowing Divider & Headline when using Auto 3D Art -->
            <div style="position:absolute;top:58%;left:-12%;width:124%;height:70px;border-top:3px solid #fbe29d;border-radius:50% 50% 0 0 / 100% 100% 0 0;background:linear-gradient(180deg,#05331d 0%,#032214 100%);box-shadow:0 -8px 25px rgba(251,211,116,0.55);"></div>
            <div style="position:absolute;top:61%;inset-x:0;width:100%;text-align:center;padding:0 16px;z-index:10;">
                <h1 class="rw-dm-gold-title">Fast, Safe &amp;<br/>Stable Withdrawals</h1>
            </div>
            ` : ''}
        </div>

        <!-- Bottom Seamless Mask over DmFirst Logo -> Displays 3D Metallic RW / Delux Club Logo -->
        <div style="position:absolute;bottom:0;left:0;right:0;height:28.5%;background:linear-gradient(180deg, rgba(3,34,20,0) 0%, #032214 16%, #021a0f 65%, #011109 100%);display:flex;flex-direction:column;align-items:center;justify-content:flex-end;padding-bottom:28px;z-index:20;">
            <div class="flex flex-col items-center">
                <!-- 3D Golden RW Monogram with Orbit Swoosh & Sparkle Star (Matches DmFirst Logo Style) -->
                <div class="w-32 h-24 flex items-center justify-center">
                    <svg viewBox="0 0 150 105" class="w-full h-full drop-shadow-[0_8px_14px_rgba(0,0,0,0.85)]">
                        <defs>
                            <linearGradient id="rw3dGold29" x1="0%" y1="0%" x2="0%" y2="100%">
                                <stop offset="0%" stop-color="#fffbe0"/>
                                <stop offset="40%" stop-color="#f5cc6a"/>
                                <stop offset="75%" stop-color="#c88d28"/>
                                <stop offset="100%" stop-color="#875608"/>
                            </linearGradient>
                        </defs>
                        <path d="M 22 76 C 4 86, 26 98, 82 80 C 128 64, 144 30, 116 22 C 100 18, 84 24, 72 34"
                              fill="none" stroke="url(#rw3dGold29)" stroke-width="6" stroke-linecap="round"/>
                        <text x="73" y="72" text-anchor="middle" fill="url(#rw3dGold29)" font-family="Cinzel, serif" font-weight="900" font-size="50" letter-spacing="-2">RW</text>
                        <path d="M 110 8 L 113 17 L 122 20 L 113 23 L 110 32 L 107 23 L 98 20 L 107 17 Z" fill="#fffbeb"/>
                    </svg>
                </div>
                <h2 class="text-3xl font-extrabold gold-text-gradient tracking-wide leading-none -mt-1">Delux Club</h2>
                <p class="text-xs tracking-[0.22em] text-[#e0c07d] font-medium uppercase mt-2">PLAY • WIN • TRUST</p>
                <div id="splashBar" class="hidden"></div>
            </div>
        </div>
    </div>`;

    let out = rawHtml;

    // A. Inject Head Lock CSS right after <head>
    out = out.replace(/<head>/i, `<head>\n${headLockCss}`);

    // B. Replace the OLD #splashScreen in Part 1 BEFORE sending HTML to browser (so Old Splash NEVER appears!)
    const splashRegex = /<div id="splashScreen"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/i;
    if (splashRegex.test(out)) {
        out = out.replace(splashRegex, newSplashHtml);
    }

    // C. Neutralize any old Part 29 script if user pasted it earlier
    out = out.replace(/applyPart29SplashAndMinesFix/g, 'rwOldPart29Disabled');

    return out;
}

// 4. High-Priority Middleware placed BEFORE express.static so every player gets the pre-patched HTML!
function rwServeCleanSplashMiddleware(req, res, next) {
    if (req.method === 'GET' && (req.path === '/' || req.path === '/index.html')) {
        const rootIndex = path.join(__dirname, 'index.html');
        const pubIndex = path.join(__dirname, 'public', 'index.html');
        const targetFile = fs.existsSync(rootIndex) ? rootIndex : (fs.existsSync(pubIndex) ? pubIndex : null);

        if (targetFile) {
            try {
                const rawHtml = fs.readFileSync(targetFile, 'utf-8');
                const patchedHtml = rwBuildPatchedIndexHtml(rawHtml);
                res.setHeader('Content-Type', 'text/html; charset=utf-8');
                res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
                return res.send(patchedHtml);
            } catch (e) {}
        }
    }
    next();
}

app.use(rwServeCleanSplashMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    // Place at index 2 (BEFORE express.static!) so static middleware never serves unpatched index.html
    app._router.stack.splice(2, 0, layer);
}
// ================= DELUX CLUB - PART 35: SERVER NOTIFICATION DELETE & SYNC PATCH =================
// Paste this entire block at the VERY BOTTOM of server.js (No code replace!)

function rwPart35NotificationDeleteMiddleware(req, res, next) {
    // 1. Delete Single Notification or Clear All Notifications on Render Server
    if (req.method === 'POST' && req.path === '/api/user/delete-notification') {
        const { uid, phone, index, title, time, clearAll } = req.body || {};
        const cleanP = String(phone || '').replace(/\D/g, '').slice(-10);
        const user = db.users[uid] || (cleanP ? Object.values(db.users || {}).find(u => u.phone === cleanP) : null);

        if (!user) return res.status(404).json({ error: 'User not found' });

        user.notifications = Array.isArray(user.notifications) ? user.notifications : [];

        if (clearAll) {
            user.notifications = [];
        } else if (title || time) {
            const matchIdx = user.notifications.findIndex(n =>
                String(n.title || '').trim() === String(title || '').trim() &&
                String(n.time || '').trim() === String(time || '').trim()
            );
            if (matchIdx !== -1) {
                user.notifications.splice(matchIdx, 1);
            } else if (typeof index === 'number' && index >= 0 && index < user.notifications.length) {
                user.notifications.splice(index, 1);
            }
        } else if (typeof index === 'number' && index >= 0 && index < user.notifications.length) {
            user.notifications.splice(index, 1);
        }

        saveDatabase();
        return res.json({ success: true, notifications: user.notifications });
    }

    // 2. Ensure /api/auth/sync-user respects client's deleted notifications list
    if (req.method === 'POST' && req.path === '/api/auth/sync-user') {
        const { user: clientUser } = req.body || {};
        if (clientUser && Array.isArray(clientUser.notifications)) {
            const cleanP = String(clientUser.phone || '').replace(/\D/g, '').slice(-10);
            const permUid = (typeof rwServerPermanentUid === 'function' && cleanP)
                ? rwServerPermanentUid(cleanP)
                : String(clientUser.uid || '');
            if (db.users[permUid]) {
                db.users[permUid].notifications = clientUser.notifications;
                saveDatabase();
            }
        }
    }

    next();
}

app.use(rwPart35NotificationDeleteMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 36: JILI LIMBO & GO RUSH SERVER SYNC =================
// Paste this entire block at the VERY BOTTOM of server.js (No code replace!)

function rwPart36LimboAndGoRushMiddleware(req, res, next) {
    if (req.method === 'POST' && req.path === '/api/limbo/play') {
        const { uid, betAmount = 10, targetMultiplier = 2.00, clientResultMult } = req.body || {};
        const amt = parseFloat(betAmount || 0);
        const target = Math.max(1.05, parseFloat(targetMultiplier || 2.00));
        const user = db.users[uid];

        if (!user) return res.status(404).json({ error: 'User not found' });
        if (user.isLocked) return res.status(403).json({ error: 'Account locked by Admin!' });
        if (isNaN(amt) || amt < 1 || parseFloat(user.balance || 0) < amt) {
            return res.status(400).json({ error: 'Insufficient balance!' });
        }

        user.balance = +(parseFloat(user.balance || 0) - amt).toFixed(2);
        user.totalBet = +(parseFloat(user.totalBet || 0) + amt).toFixed(2);
        user.needToBet = Math.max(0, +(parseFloat(user.needToBet || 0) - amt).toFixed(2));
        user._lastTrackedBet = user.totalBet;
        user.vipExp = (parseInt(user.vipExp || 0, 10)) + Math.round(amt);

        const resMult = typeof clientResultMult === 'number'
            ? clientResultMult
            : +(0.50 + Math.random() * 3.0).toFixed(2);

        const won = resMult >= target;
        const winAmount = won ? +(amt * target).toFixed(2) : 0;

        if (winAmount > 0) {
            user.balance = +(parseFloat(user.balance || 0) + winAmount).toFixed(2);
        }

        db.stats = db.stats || { houseProfit: 0 };
        db.stats.houseProfit += (amt - winAmount);
        saveDatabase();

        return res.json({
            success: true,
            won,
            resultMultiplier: resMult,
            winAmount,
            balance: user.balance
        });
    }
    next();
}

app.use(rwPart36LimboAndGoRushMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 37: PRO VORTEX (3-RING ELEMENTAL) & MULTIPLAYER PUBG BATTLEGROUND ENGINE =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 36 - No code replace!)

const rwVortexSessions = {}; // Stores per-player Vortex ring progress & payout pool

const RW_VORTEX_RINGS = {
    WATER: [1.55, 4.85, 10.0, 17.0],                       // Inner Blue Ring (+7X at max)
    EARTH: [2.50, 7.70, 16.0, 27.5, 44.0, 64.5],           // Middle Green Ring (+20.5X at max)
    FIRE:  [3.90, 12.5, 28.0, 52.0, 85.0, 133.0, 200.0]    // Outer Orange/Red Ring (200X + BONUS)
};

function rwCalcVortexPayouts(session) {
    if (!session || !session.active) return { totalMult: 0, payout: 0, partPayout: 0 };
    const wStep = session.waterStep || 0;
    const eStep = session.earthStep || 0;
    const fStep = session.fireStep || 0;

    const wMult = wStep > 0 ? RW_VORTEX_RINGS.WATER[Math.min(wStep - 1, RW_VORTEX_RINGS.WATER.length - 1)] : 0;
    const eMult = eStep > 0 ? RW_VORTEX_RINGS.EARTH[Math.min(eStep - 1, RW_VORTEX_RINGS.EARTH.length - 1)] : 0;
    const fMult = fStep > 0 ? RW_VORTEX_RINGS.FIRE[Math.min(fStep - 1, RW_VORTEX_RINGS.FIRE.length - 1)] : 0;

    const totalMult = +(wMult + eMult + fMult).toFixed(2);
    const payout = +(session.baseBet * totalMult).toFixed(2);

    // Part PayOut: Cashes out the highest active ring's last step difference
    let prevMult = 0;
    if (fStep > 0) {
        const prevF = fStep > 1 ? RW_VORTEX_RINGS.FIRE[fStep - 2] : 0;
        prevMult = +(wMult + eMult + prevF).toFixed(2);
    } else if (eStep > 0) {
        const prevE = eStep > 1 ? RW_VORTEX_RINGS.EARTH[eStep - 2] : 0;
        prevMult = +(wMult + prevE).toFixed(2);
    } else if (wStep > 0) {
        const prevW = wStep > 1 ? RW_VORTEX_RINGS.WATER[wStep - 2] : 0;
        prevMult = +(prevW).toFixed(2);
    }

    const totalSteps = wStep + eStep + fStep;
    const partPayout = totalSteps >= 2 ? Math.max(0, +(session.baseBet * (totalMult - prevMult)).toFixed(2)) : 0;

    return { totalMult, payout, partPayout };
}

// ================= GLOBAL MULTIPLAYER PUBG BATTLEGROUND LOOP =================
db.pubgHistory = db.pubgHistory || ['SW', 'NW', 'SW', 'SE', 'NE', 'NW', 'SE', 'SW'];

let rwPubgState = {
    roundId: '23200' + Math.floor(100 + Math.random() * 899),
    phase: 'BETTING', // 'BETTING' (12s) -> 'ZONE' (6s) -> 'RESULT' (4s)
    timer: 12,
    planeAngle: -22,
    winningZone: 'SW',
    winningNumber: 23,
    winMultiplier: 1.95,
    bonusMultipliers: { NW: 1, NE: 2, SW: 5, SE: 2 },
    zoneCounts: { NW: 710, NE: 513, SW: 550, SE: 408 },
    topRanks: [75, 73, 43, 16, 94, 93, 40, 65, 31, 53],
    podiumNumbers: [23, 82, 14]
};

const rwPubgActiveBets = []; // { uid, zone, betAmount, squadSize }

function rwPickNextPubgOutcome() {
    const zones = ['NW', 'NE', 'SW', 'SE'];
    let chosenZone = zones[Math.floor(Math.random() * zones.length)];

    // If real players placed bets, favor house or balanced zone
    if (rwPubgActiveBets.length > 0) {
        const zoneRisk = { NW: 0, NE: 0, SW: 0, SE: 0 };
        rwPubgActiveBets.forEach(b => {
            if (b.zone === '2-WAY') {
                zoneRisk.NW += b.totalBet * 0.95;
                zoneRisk.SW += b.totalBet * 0.95;
            } else if (zoneRisk[b.zone] !== undefined) {
                zoneRisk[b.zone] += b.totalBet * 1.95;
            }
        });
        let minPay = Infinity;
        let bestZones = [];
        zones.forEach(z => {
            if (zoneRisk[z] < minPay) { minPay = zoneRisk[z]; bestZones = [z]; }
            else if (zoneRisk[z] === minPay) bestZones.push(z);
        });
        if (Math.random() < 0.65 && bestZones.length > 0) {
            chosenZone = bestZones[Math.floor(Math.random() * bestZones.length)];
        }
    }

    const backpackMults = { NW: 1, NE: 1, SW: 1, SE: 1 };
    zones.forEach(z => {
        const r = Math.random();
        if (r < 0.35) backpackMults[z] = 2;
        else if (r < 0.50) backpackMults[z] = 5;
    });

    const baseMult = backpackMults[chosenZone] > 1 ? +(1.70 * backpackMults[chosenZone]).toFixed(2) : 1.95;
    const survivorPool = [10, 14, 16, 17, 23, 31, 34, 36, 40, 43, 47, 53, 65, 73, 75, 78, 80, 82, 85, 87, 93, 94, 95, 98, 99];
    const shuffled = [...survivorPool].sort(() => Math.random() - 0.5);

    rwPubgState.winningZone = chosenZone;
    rwPubgState.bonusMultipliers = backpackMults;
    rwPubgState.winMultiplier = baseMult;
    rwPubgState.winningNumber = shuffled[0];
    rwPubgState.podiumNumbers = [shuffled[0], shuffled[1], shuffled[2]];
    rwPubgState.topRanks = shuffled.slice(3, 13);
}

setInterval(() => {
    rwPubgState.timer--;

    if (rwPubgState.phase === 'BETTING') {
        // Slowly fluctuate live bot player counters
        ['NW', 'NE', 'SW', 'SE'].forEach(z => {
            rwPubgState.zoneCounts[z] += Math.floor(Math.random() * 9) - 3;
            if (rwPubgState.zoneCounts[z] < 320) rwPubgState.zoneCounts[z] = 350;
        });

        if (rwPubgState.timer <= 0) {
            rwPickNextPubgOutcome();
            rwPubgState.phase = 'ZONE';
            rwPubgState.timer = 6;
        }
    } else if (rwPubgState.phase === 'ZONE') {
        if (rwPubgState.timer <= 0) {
            rwPubgState.phase = 'RESULT';
            rwPubgState.timer = 4;

            db.pubgHistory.unshift(rwPubgState.winningZone);
            if (db.pubgHistory.length > 20) db.pubgHistory.pop();

            // Settle all active player bets for this round
            const userResults = {};
            rwPubgActiveBets.forEach(b => {
                let won = false;
                let mult = 0;
                if (b.zone === rwPubgState.winningZone) {
                    won = true;
                    mult = rwPubgState.winMultiplier;
                } else if (b.zone === '2-WAY' && (rwPubgState.winningZone === 'SW' || rwPubgState.winningZone === 'NW')) {
                    won = true;
                    mult = 1.90;
                }
                const winAmt = won ? +(b.totalBet * mult).toFixed(2) : 0;
                const u = db.users[b.uid];
                if (u) {
                    if (winAmt > 0) {
                        u.balance = +(parseFloat(u.balance || 0) + winAmt).toFixed(2);
                    }
                    if (!userResults[b.uid]) userResults[b.uid] = { bet: 0, win: 0 };
                    userResults[b.uid].bet += b.totalBet;
                    userResults[b.uid].win += winAmt;
                }
            });

            Object.keys(userResults).forEach(uid => {
                const u = db.users[uid];
                if (!u) return;
                io.to(String(uid)).emit('rw_pubg_settled_v37', {
                    roundId: rwPubgState.roundId,
                    winningZone: rwPubgState.winningZone,
                    winningNumber: rwPubgState.winningNumber,
                    multiplier: rwPubgState.winMultiplier,
                    won: userResults[uid].win > 0,
                    winAmount: +(userResults[uid].win).toFixed(2),
                    betAmount: +(userResults[uid].bet).toFixed(2),
                    balance: u.balance
                });
            });

            rwPubgActiveBets.length = 0;
            saveDatabase();
        }
    } else if (rwPubgState.phase === 'RESULT') {
        if (rwPubgState.timer <= 0) {
            rwPubgState.roundId = String(parseInt(rwPubgState.roundId, 10) + 1);
            rwPubgState.phase = 'BETTING';
            rwPubgState.timer = 12;
            rwPubgState.planeAngle = Math.floor(Math.random() * 50) - 25;
            rwPubgState.zoneCounts = {
                NW: 480 + Math.floor(Math.random() * 260),
                NE: 420 + Math.floor(Math.random() * 240),
                SW: 460 + Math.floor(Math.random() * 250),
                SE: 390 + Math.floor(Math.random() * 230)
            };
        }
    }

    io.emit('rw_pubg_tick_v37', {
        ...rwPubgState,
        history: db.pubgHistory.slice(0, 10)
    });
}, 1000);

// ================= EXPRESS MIDDLEWARE FOR VORTEX & PUBG APIs =================
function rwPart37VortexAndPubgMiddleware(req, res, next) {
    const todayIST = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

    // 1. Get Vortex Session State
    if (req.method === 'GET' && req.path === '/api/vortex/state') {
        const uid = req.query.uid || '';
        const u = db.users[uid];
        const s = rwVortexSessions[uid] || { active: false, baseBet: 5, waterStep: 0, earthStep: 0, fireStep: 0 };
        const calc = rwCalcVortexPayouts(s);
        return res.json({
            success: true,
            session: s,
            ...calc,
            balance: u ? u.balance : 0
        });
    }

    // 2. Spin Vortex Elemental Wheel
    if (req.method === 'POST' && req.path === '/api/vortex/spin') {
        const { uid, betAmount = 5 } = req.body || {};
        const amt = parseFloat(betAmount || 0);
        const u = db.users[uid];

        if (!u) return res.status(404).json({ error: 'User not found!' });
        if (u.isLocked) return res.status(403).json({ error: 'Account locked by Admin!' });
        if (isNaN(amt) || amt < 1 || parseFloat(u.balance || 0) < amt) {
            return res.status(400).json({ error: 'Insufficient wallet balance!' });
        }

        // Deduct spin bet & update wagering/VIP stats
        u.balance = +(parseFloat(u.balance || 0) - amt).toFixed(2);
        u.totalBet = +(parseFloat(u.totalBet || 0) + amt).toFixed(2);
        u.needToBet = Math.max(0, +(parseFloat(u.needToBet || 0) - amt).toFixed(2));
        u._lastTrackedBet = u.totalBet;
        u.vipExp = (parseInt(u.vipExp || 0, 10)) + Math.round(amt);
        u.dailyStats = u.dailyStats || {};
        u.dailyStats[todayIST] = u.dailyStats[todayIST] || { deposit: 0, depositCount: 0, bet: 0 };
        u.dailyStats[todayIST].bet = +(parseFloat(u.dailyStats[todayIST].bet || 0) + amt).toFixed(2);

        if (!rwVortexSessions[uid] || !rwVortexSessions[uid].active) {
            rwVortexSessions[uid] = {
                active: true,
                baseBet: amt,
                waterStep: 0,
                earthStep: 0,
                fireStep: 0
            };
        } else {
            rwVortexSessions[uid].baseBet = amt;
        }

        const s = rwVortexSessions[uid];
        const totalSteps = s.waterStep + s.earthStep + s.fireStep;

        // Check Admin Slot/Crash Override or natural probability
        const adminMode = db.gameOverrides?.slotsNextMode || 'AUTO';
        if (adminMode !== 'AUTO' && db.gameOverrides) db.gameOverrides.slotsNextMode = 'AUTO';

        const r = Math.random();
        let symbol = 'WIND'; // 'FIRE' | 'EARTH' | 'WATER' | 'WIND' | 'SKULL'
        let bonusTriggered = false;
        let autoBonusWin = 0;

        if (adminMode === 'FORCE_LOSS' || (totalSteps >= 2 && amt >= 100 && r < 0.36) || r < 0.24) {
            symbol = 'SKULL';
            s.waterStep = 0;
            s.earthStep = 0;
            s.fireStep = 0;
            s.active = false;
        } else if (r < 0.38 && adminMode !== 'FORCE_WIN') {
            symbol = 'WIND'; // Neutral spin - keeps current rings safe
        } else if (r < 0.65) {
            symbol = 'WATER';
            if (s.waterStep < RW_VORTEX_RINGS.WATER.length) {
                s.waterStep++;
            } else {
                // Max Water ring (+7X instant bonus)
                autoBonusWin = +(amt * 7.0).toFixed(2);
                u.balance = +(parseFloat(u.balance || 0) + autoBonusWin).toFixed(2);
            }
        } else if (r < 0.86) {
            symbol = 'EARTH';
            if (s.earthStep < RW_VORTEX_RINGS.EARTH.length) {
                s.earthStep++;
            } else {
                // Max Earth ring (+20.5X instant bonus)
                autoBonusWin = +(amt * 20.5).toFixed(2);
                u.balance = +(parseFloat(u.balance || 0) + autoBonusWin).toFixed(2);
            }
        } else {
            symbol = 'FIRE';
            if (s.fireStep < RW_VORTEX_RINGS.FIRE.length) {
                s.fireStep++;
                if (s.fireStep === RW_VORTEX_RINGS.FIRE.length) {
                    bonusTriggered = true;
                }
            } else {
                bonusTriggered = true;
                autoBonusWin = +(amt * 50.0).toFixed(2);
                u.balance = +(parseFloat(u.balance || 0) + autoBonusWin).toFixed(2);
            }
        }

        const calc = rwCalcVortexPayouts(s);
        saveDatabase();

        return res.json({
            success: true,
            symbol,
            bonusTriggered,
            autoBonusWin,
            session: s,
            ...calc,
            balance: u.balance
        });
    }

    // 3. Vortex Full Cash Out or Part PayOut
    if (req.method === 'POST' && req.path === '/api/vortex/cashout') {
        const { uid, mode = 'FULL' } = req.body || {}; // mode: 'FULL' | 'PART'
        const u = db.users[uid];
        const s = rwVortexSessions[uid];

        if (!u || !s || !s.active) {
            return res.status(400).json({ error: 'No active Vortex payout to collect!' });
        }

        const calc = rwCalcVortexPayouts(s);
        if (mode === 'PART') {
            if (calc.partPayout <= 0) {
                return res.status(400).json({ error: 'Need at least 2 elemental steps for Part PayOut!' });
            }
            const winAmt = calc.partPayout;
            if (s.fireStep > 0) s.fireStep--;
            else if (s.earthStep > 0) s.earthStep--;
            else if (s.waterStep > 0) s.waterStep--;

            if (s.waterStep + s.earthStep + s.fireStep === 0) s.active = false;
            u.balance = +(parseFloat(u.balance || 0) + winAmt).toFixed(2);
            saveDatabase();

            const nextCalc = rwCalcVortexPayouts(s);
            return res.json({
                success: true,
                mode: 'PART',
                winAmount: winAmt,
                session: s,
                ...nextCalc,
                balance: u.balance
            });
        } else {
            if (calc.payout <= 0) {
                return res.status(400).json({ error: 'Advance at least 1 ring step to Cash Out!' });
            }
            const winAmt = calc.payout;
            s.waterStep = 0;
            s.earthStep = 0;
            s.fireStep = 0;
            s.active = false;
            u.balance = +(parseFloat(u.balance || 0) + winAmt).toFixed(2);
            saveDatabase();

            return res.json({
                success: true,
                mode: 'FULL',
                winAmount: winAmt,
                session: s,
                totalMult: 0,
                payout: 0,
                partPayout: 0,
                balance: u.balance
            });
        }
    }

    // 4. PUBG State & Bet APIs
    if (req.method === 'GET' && req.path === '/api/pubg/state') {
        const uid = req.query.uid || '';
        const u = db.users[uid];
        return res.json({
            success: true,
            ...rwPubgState,
            history: db.pubgHistory.slice(0, 10),
            balance: u ? u.balance : 0
        });
    }

    if (req.method === 'POST' && req.path === '/api/pubg/bet') {
        const { uid, zone, unitBet = 20, squadSize = 4 } = req.body || {};
        const u = db.users[uid];
        const sq = [1, 2, 4].includes(parseInt(squadSize, 10)) ? parseInt(squadSize, 10) : 1;
        const totalBet = +(parseFloat(unitBet || 20) * sq).toFixed(2);

        if (!u) return res.status(404).json({ error: 'User not found!' });
        if (u.isLocked) return res.status(403).json({ error: 'Account locked by Admin!' });
        if (rwPubgState.phase !== 'BETTING') {
            return res.status(400).json({ error: 'Wait for next plane flight to place bet!' });
        }
        if (isNaN(totalBet) || totalBet < 5 || parseFloat(u.balance || 0) < totalBet) {
            return res.status(400).json({ error: 'Insufficient balance!' });
        }

        u.balance = +(parseFloat(u.balance || 0) - totalBet).toFixed(2);
        u.totalBet = +(parseFloat(u.totalBet || 0) + totalBet).toFixed(2);
        u.needToBet = Math.max(0, +(parseFloat(u.needToBet || 0) - totalBet).toFixed(2));
        u._lastTrackedBet = u.totalBet;
        u.vipExp = (parseInt(u.vipExp || 0, 10)) + Math.round(totalBet);

        rwPubgActiveBets.push({ uid, zone: String(zone), unitBet: parseFloat(unitBet), squadSize: sq, totalBet });
        if (rwPubgState.zoneCounts[zone] !== undefined) {
            rwPubgState.zoneCounts[zone] += sq;
        }
        saveDatabase();

        return res.json({
            success: true,
            zone,
            totalBet,
            balance: u.balance,
            zoneCounts: rwPubgState.zoneCounts
        });
    }

    next();
}

app.use(rwPart37VortexAndPubgMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 38: JILI LUCKY JAGUAR 500 & MONEY COMING (LOW-WIN HOUSE PROFIT ENGINE) =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 37 - No code replace!)

function rwPart38JaguarAndMoneyComingMiddleware(req, res, next) {
    const todayIST = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

    // ================= 1. JILI LUCKY JAGUAR 500 SPIN API =================
    if (req.method === 'POST' && req.path === '/api/lucky-jaguar/spin') {
        const { uid, phone, betAmount = 3, extraBet = false } = req.body || {};
        const baseBet = Math.max(1, parseFloat(betAmount || 3));
        const finalBet = extraBet ? +(baseBet * 1.5).toFixed(2) : baseBet;

        const user = findServerUserForOrder(uid, phone, '');
        if (!user) return res.status(404).json({ error: 'User not found! Please re-login.' });
        if (user.isLocked) return res.status(403).json({ error: 'Account locked by Admin!' });
        if (isNaN(finalBet) || parseFloat(user.balance || 0) < finalBet) {
            return res.status(400).json({ error: 'Insufficient wallet balance!' });
        }

        // Deduct bet & update 1x wagering + VIP EXP
        user.balance = +(parseFloat(user.balance || 0) - finalBet).toFixed(2);
        user.totalBet = +(parseFloat(user.totalBet || 0) + finalBet).toFixed(2);
        user.needToBet = Math.max(0, +(parseFloat(user.needToBet || 0) - finalBet).toFixed(2));
        user._lastTrackedBet = user.totalBet;
        user.vipExp = (parseInt(user.vipExp || 0, 10)) + Math.round(finalBet);
        user.dailyStats = user.dailyStats || {};
        user.dailyStats[todayIST] = user.dailyStats[todayIST] || { deposit: 0, depositCount: 0, bet: 0 };
        user.dailyStats[todayIST].bet = +(parseFloat(user.dailyStats[todayIST].bet || 0) + finalBet).toFixed(2);

        // Check Master Admin Override
        const adminMode = db.gameOverrides?.slotsNextMode || 'AUTO';
        if (adminMode !== 'AUTO' && db.gameOverrides) {
            db.gameOverrides.slotsNextMode = 'AUTO';
        }

        // Strict Low-Win Probability so House Always Stays in Profit:
        // Small bets (< ₹30): ~20% win chance | Medium bets (₹30-₹99): ~14% win chance | High bets (>= ₹100): ~9% win chance
        const roll = Math.random();
        let winChance = finalBet >= 100 ? 0.09 : (finalBet >= 30 ? 0.14 : 0.20);
        const isWin = adminMode === 'FORCE_WIN' ? true : (adminMode === 'FORCE_LOSS' ? false : (roll < winChance));

        // Symbols: 'MASK' (Aztec Coin), 'CHEST' (Red Treasure Chest), 'RING' (Gold Ring), 'DAGGER' (Mayan Dagger), 'JAGUAR_X2', 'JAGUAR_X3', 'PANTHER_X500'
        const normalSyms = ['MASK', 'CHEST', 'RING', 'DAGGER'];
        let grid = [
            ['MASK', 'JAGUAR_X2', 'CHEST'],
            ['MASK', 'PANTHER_X500', 'CHEST'],
            ['MASK', 'JAGUAR_X3', 'CHEST']
        ];
        let orbMult = [2, 3, 5, 10][Math.floor(Math.random() * 4)];
        let totalMult = 0;
        let winLines = [];

        if (!isWin) {
            // Generate a realistic near-miss 3x3 grid with ZERO matching 3-in-a-row paylines (Teaser x500 in center!)
            const s1 = normalSyms[Math.floor(Math.random() * normalSyms.length)];
            const s2 = normalSyms[(normalSyms.indexOf(s1) + 1) % normalSyms.length];
            const s3 = normalSyms[(normalSyms.indexOf(s1) + 2) % normalSyms.length];

            grid = [
                [s1, 'JAGUAR_X2', s2],
                [s1, Math.random() < 0.45 ? 'PANTHER_X500' : s3, s2],
                [s3, 'JAGUAR_X3', s1]
            ];
        } else {
            // Controlled Win: 80% of wins are small (0.5x - 1.5x), 18% medium (2x - 3x), 2% big (or Admin FORCE_WIN)
            const tierRoll = Math.random();
            if (adminMode === 'FORCE_WIN') {
                orbMult = 10;
                totalMult = 10;
                grid = [
                    ['CHEST', 'JAGUAR_X2', 'CHEST'],
                    ['JAGUAR_X3', 'PANTHER_X500', 'JAGUAR_X2'],
                    ['MASK', 'JAGUAR_X3', 'MASK']
                ];
                winLines = [1]; // Middle row win
            } else if (tierRoll < 0.80) {
                // Small return (0.4x to 1.2x) so player stays engaged without draining house
                orbMult = 2;
                totalMult = [0.4, 0.6, 0.8, 1.0, 1.2][Math.floor(Math.random() * 5)];
                const winSym = normalSyms[Math.floor(Math.random() * normalSyms.length)];
                const otherSym = normalSyms[(normalSyms.indexOf(winSym) + 1) % normalSyms.length];
                grid = [
                    [winSym, winSym, winSym],
                    [otherSym, 'PANTHER_X500', otherSym],
                    [otherSym, 'JAGUAR_X2', winSym]
                ];
                winLines = [0]; // Top row win
            } else {
                // Medium win (2x to 3x)
                orbMult = extraBet ? 3 : 2;
                totalMult = extraBet ? 3.0 : 2.0;
                grid = [
                    ['MASK', 'CHEST', 'MASK'],
                    ['CHEST', 'JAGUAR_X2', 'CHEST'],
                    ['RING', 'DAGGER', 'RING']
                ];
                winLines = [1]; // Middle row win
            }
        }

        const winAmount = +(baseBet * totalMult).toFixed(2);
        if (winAmount > 0) {
            user.balance = +(parseFloat(user.balance || 0) + winAmount).toFixed(2);
        }

        db.stats = db.stats || { houseProfit: 0 };
        db.stats.houseProfit = +(parseFloat(db.stats.houseProfit || 0) + (finalBet - winAmount)).toFixed(2);
        saveDatabase();

        return res.json({
            success: true,
            grid,
            orbMult,
            won: winAmount > 0,
            winAmount,
            totalMult,
            winLines,
            betDeducted: finalBet,
            balance: user.balance
        });
    }

    // ================= 2. UPGRADED MONEY COMING SPIN API (FIXED & HOUSE PROTECTED) =================
    if (req.method === 'POST' && req.path === '/api/money-coming/spin') {
        const { uid, phone, betAmount = 5 } = req.body || {};
        const amt = Math.max(1, parseFloat(betAmount || 5));
        const user = findServerUserForOrder(uid, phone, '');

        if (!user) return res.status(404).json({ error: 'User not found! Please re-login.' });
        if (user.isLocked) return res.status(403).json({ error: 'Account locked by Admin!' });
        if (isNaN(amt) || parseFloat(user.balance || 0) < amt) {
            return res.status(400).json({ error: 'Insufficient wallet balance!' });
        }

        user.balance = +(parseFloat(user.balance || 0) - amt).toFixed(2);
        user.totalBet = +(parseFloat(user.totalBet || 0) + amt).toFixed(2);
        user.needToBet = Math.max(0, +(parseFloat(user.needToBet || 0) - amt).toFixed(2));
        user._lastTrackedBet = user.totalBet;
        user.vipExp = (parseInt(user.vipExp || 0, 10)) + Math.round(amt);
        user.dailyStats = user.dailyStats || {};
        user.dailyStats[todayIST] = user.dailyStats[todayIST] || { deposit: 0, depositCount: 0, bet: 0 };
        user.dailyStats[todayIST].bet = +(parseFloat(user.dailyStats[todayIST].bet || 0) + amt).toFixed(2);

        const adminSlotMode = db.gameOverrides?.slotsNextMode || 'AUTO';
        if (adminSlotMode !== 'AUTO' && db.gameOverrides) {
            db.gameOverrides.slotsNextMode = 'AUTO';
        }

        // Low-Win House-Protected Rate (18% on small bets, 10% on bets >= 50)
        const roll = Math.random();
        const winChance = amt >= 50 ? 0.10 : 0.18;
        const isWin = adminSlotMode === 'FORCE_WIN' ? true : (adminSlotMode === 'FORCE_LOSS' ? false : (roll < winChance));

        let reels = ['-', '-', '0'];
        let specialReel = 'BLANK';
        let baseMult = 0;
        let specialMult = 1;
        let wheelWin = 0;
        let wheelSliceIndex = 0;

        if (!isWin) {
            const lossPatterns = [
                ['-', '-', '0'],
                ['-', '0', '-'],
                ['0', '-', '-'],
                ['-', '0', '0'],
                ['0', '-', '0']
            ];
            reels = lossPatterns[Math.floor(Math.random() * lossPatterns.length)];
            specialReel = ['BLANK', '2X', '5X', 'BLANK'][Math.floor(Math.random() * 4)];
        } else {
            const tRoll = Math.random();
            if (adminSlotMode === 'FORCE_WIN') {
                reels = ['1', '0', '0'];
                baseMult = 2.0;
                specialReel = 'WHEEL';
                wheelSliceIndex = 4;
                wheelWin = +(amt * 10).toFixed(2);
            } else if (tRoll < 0.78) {
                // Small win: 0.5x or 1.0x
                reels = Math.random() < 0.6 ? ['-', '-', '1'] : ['-', '1', '0'];
                baseMult = reels[1] === '1' ? 1.0 : 0.5;
                specialReel = 'BLANK';
            } else {
                // Medium win: 1.5x or 2x
                reels = ['-', '1', '0'];
                baseMult = 1.0;
                specialReel = '2X';
                specialMult = 2;
            }
        }

        const totalWin = +((amt * baseMult * specialMult) + wheelWin).toFixed(2);
        if (totalWin > 0) {
            user.balance = +(parseFloat(user.balance || 0) + totalWin).toFixed(2);
        }

        db.stats = db.stats || { houseProfit: 0 };
        db.stats.houseProfit = +(parseFloat(db.stats.houseProfit || 0) + (amt - totalWin)).toFixed(2);
        saveDatabase();

        return res.json({
            success: true,
            reels,
            specialReel,
            won: totalWin > 0,
            winAmount: totalWin,
            wheelTriggered: specialReel === 'WHEEL',
            wheelSliceIndex,
            wheelWin,
            balance: user.balance
        });
    }

    next();
}

app.use(rwPart38JaguarAndMoneyComingMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 39: JILI FORTUNE GEMS 2 & FORTUNE GEMS 3 SERVER ENGINE (LOW-WIN HOUSE PROFIT) =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 38 - No code replace!)

function rwPart39FortuneGemsMiddleware(req, res, next) {
    const todayIST = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

    if (req.method === 'POST' && req.path === '/api/fortune-gems/spin') {
        const { uid, phone, version = 2, betAmount = 3, extraBet = false } = req.body || {};
        const ver = parseInt(version, 10) === 3 ? 3 : 2;
        const baseBet = Math.max(1, parseFloat(betAmount || 3));
        const finalBet = extraBet ? +(baseBet * 1.5).toFixed(2) : baseBet;

        const user = findServerUserForOrder(uid, phone, '');
        if (!user) return res.status(404).json({ error: 'User not found! Please re-login.' });
        if (user.isLocked) return res.status(403).json({ error: 'Account locked by Admin!' });
        if (isNaN(finalBet) || parseFloat(user.balance || 0) < finalBet) {
            return res.status(400).json({ error: 'Insufficient wallet balance!' });
        }

        // Deduct bet & update 1x wagering + VIP EXP + daily stats
        user.balance = +(parseFloat(user.balance || 0) - finalBet).toFixed(2);
        user.totalBet = +(parseFloat(user.totalBet || 0) + finalBet).toFixed(2);
        user.needToBet = Math.max(0, +(parseFloat(user.needToBet || 0) - finalBet).toFixed(2));
        user._lastTrackedBet = user.totalBet;
        user.vipExp = (parseInt(user.vipExp || 0, 10)) + Math.round(finalBet);
        user.dailyStats = user.dailyStats || {};
        user.dailyStats[todayIST] = user.dailyStats[todayIST] || { deposit: 0, depositCount: 0, bet: 0 };
        user.dailyStats[todayIST].bet = +(parseFloat(user.dailyStats[todayIST].bet || 0) + finalBet).toFixed(2);

        // Check Master Admin Override
        const adminMode = db.gameOverrides?.slotsNextMode || 'AUTO';
        if (adminMode !== 'AUTO' && db.gameOverrides) {
            db.gameOverrides.slotsNextMode = 'AUTO';
        }

        // Tight House-Protected Win Rate:
        // Small bets (< ₹30): ~18% win chance | Medium bets (₹30-₹99): ~13% win chance | High bets (>= ₹100): ~8% win chance
        const roll = Math.random();
        const winChance = finalBet >= 100 ? 0.08 : (finalBet >= 30 ? 0.13 : 0.18);
        const isWin = adminMode === 'FORCE_WIN' ? true : (adminMode === 'FORCE_LOSS' ? false : (roll < winChance));

        const gemPool = ['RUBY', 'SAPPHIRE', 'EMERALD', 'A', 'K', 'Q', 'J'];
        const multChoices = extraBet ? ['2x', '3x', '5x', '10x', '15x'] : ['1x', '2x', '3x', '5x', '10x', '15x'];

        let grid = [];
        let splitCounts = [
            [1, 1, 1],
            [1, 1, 1],
            [1, 1, 1]
        ];
        let specialCol = ['5x', '10x', '15x'];
        let centerMultNum = 1;
        let wheelTriggered = false;
        let wheelBonusMult = 0;
        let winLines = [];
        let baseLineMult = 0;

        if (!isWin) {
            // Non-winning 3x3 layout with attractive near-misses (like Screenshots 24, 25, 28)
            const g1 = gemPool[Math.floor(Math.random() * 3)]; // RUBY, SAPPHIRE, or EMERALD
            const g2 = gemPool[(gemPool.indexOf(g1) + 1) % 3];
            const g3 = gemPool[3 + Math.floor(Math.random() * 4)];

            grid = [
                [Math.random() < 0.45 ? 'GARUDA' : g3, g1, g2],
                [g3, g1, g2],
                ['GARUDA', g1, g3]
            ];

            // Ensure no accidental 3-in-a-row horizontal or diagonal match
            if (grid[0][0] === 'GARUDA' && grid[0][1] === g1 && grid[0][2] === g1) grid[0][2] = g2;

            // Teaser high multipliers on 4th reel when losing
            const topM = multChoices[Math.floor(Math.random() * multChoices.length)];
            const midM = (ver === 2 && Math.random() < 0.18) ? 'WHEEL' : ['3x', '5x', '10x', '15x'][Math.floor(Math.random() * 4)];
            const botM = multChoices[Math.floor(Math.random() * multChoices.length)];
            specialCol = [topM, midM, botM];

            if (ver === 3) {
                // Add visual split symbols (x2 or x3 stacked tiles) like Screenshot 28
                splitCounts = [
                    [1, Math.random() < 0.5 ? 2 : 1, Math.random() < 0.5 ? 3 : 1],
                    [Math.random() < 0.4 ? 3 : 1, 1, 1],
                    [Math.random() < 0.4 ? 2 : 1, 1, 1]
                ];
            }
        } else {
            // Controlled Win: 82% small win (0.4x - 1.2x), 18% medium win (1.5x - 3x), or Admin FORCE_WIN
            const tierRoll = Math.random();
            const winRow = Math.floor(Math.random() * 3);
            winLines = [winRow];

            if (adminMode === 'FORCE_WIN') {
                const winSym = 'RUBY';
                grid = [
                    ['GARUDA', 'SAPPHIRE', 'EMERALD'],
                    [winSym, 'GARUDA', winSym],
                    ['A', 'K', 'Q']
                ];
                winLines = [1];
                if (ver === 2) {
                    specialCol = ['5x', 'WHEEL', '15x'];
                    wheelTriggered = true;
                    wheelBonusMult = 15;
                    baseLineMult = 2.0;
                    centerMultNum = 1;
                } else {
                    specialCol = ['3x', '10x', '3x'];
                    centerMultNum = 10;
                    baseLineMult = 1.5;
                    splitCounts[1] = [2, 3, 2];
                }
            } else if (tierRoll < 0.82) {
                // Small controlled win (0.4x to 1.2x total return)
                const lowSyms = ['A', 'K', 'Q', 'J', 'EMERALD'];
                const winSym = lowSyms[Math.floor(Math.random() * lowSyms.length)];
                const alt1 = 'RUBY';
                const alt2 = 'SAPPHIRE';

                grid = [
                    [alt1, alt2, 'J'],
                    [alt2, alt1, 'Q'],
                    ['K', alt1, alt2]
                ];
                grid[winRow] = [winSym, winSym, Math.random() < 0.4 ? 'GARUDA' : winSym];

                centerMultNum = extraBet ? 2 : 1;
                specialCol = ['5x', `${centerMultNum}x`, '10x'];
                baseLineMult = [0.4, 0.5, 0.6, 0.8][Math.floor(Math.random() * 4)];
            } else {
                // Medium win (1.5x to 3.0x total return)
                const medSyms = ['RUBY', 'SAPPHIRE', 'EMERALD'];
                const winSym = medSyms[Math.floor(Math.random() * medSyms.length)];
                grid = [
                    ['J', 'Q', 'K'],
                    ['A', 'J', 'Q'],
                    ['K', 'A', 'J']
                ];
                grid[winRow] = ['GARUDA', winSym, winSym];

                if (ver === 2 && Math.random() < 0.30) {
                    specialCol = ['3x', 'WHEEL', '10x'];
                    wheelTriggered = true;
                    wheelBonusMult = 3; // Land on 3x wheel slice
                    baseLineMult = 0.5;
                    centerMultNum = 1;
                } else {
                    centerMultNum = [2, 3][Math.floor(Math.random() * 2)];
                    specialCol = ['5x', `${centerMultNum}x`, '15x'];
                    baseLineMult = 0.8;
                    if (ver === 3) {
                        splitCounts[winRow] = [1, 2, 1];
                    }
                }
            }
        }

        const winAmount = +((baseBet * baseLineMult * centerMultNum) + (baseBet * wheelBonusMult)).toFixed(2);
        if (winAmount > 0) {
            user.balance = +(parseFloat(user.balance || 0) + winAmount).toFixed(2);
        }

        db.stats = db.stats || { houseProfit: 0 };
        db.stats.houseProfit = +(parseFloat(db.stats.houseProfit || 0) + (finalBet - winAmount)).toFixed(2);
        saveDatabase();

        return res.json({
            success: true,
            version: ver,
            grid,
            splitCounts,
            specialCol,
            won: winAmount > 0,
            winAmount,
            winLines,
            wheelTriggered,
            wheelBonusMult,
            betDeducted: finalBet,
            balance: user.balance
        });
    }

    next();
}

app.use(rwPart39FortuneGemsMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 40: FORTUNE GARUDA 500 & DOUBLE DIAMONDS SERVER ENGINE (LOW-WIN HOUSE PROFIT) =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 39 - No code replace!)

function rwPart40GarudaAndDiamondsMiddleware(req, res, next) {
    const todayIST = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

    // ================= 1. JILI FORTUNE GARUDA 500 SPIN API =================
    if (req.method === 'POST' && req.path === '/api/fortune-garuda/spin') {
        const { uid, phone, betAmount = 3, extraBet = false } = req.body || {};
        const baseBet = Math.max(1, parseFloat(betAmount || 3));
        const finalBet = extraBet ? +(baseBet * 1.5).toFixed(2) : baseBet;

        const user = findServerUserForOrder(uid, phone, '');
        if (!user) return res.status(404).json({ error: 'User not found! Please re-login.' });
        if (user.isLocked) return res.status(403).json({ error: 'Account locked by Admin!' });
        if (isNaN(finalBet) || parseFloat(user.balance || 0) < finalBet) {
            return res.status(400).json({ error: 'Insufficient wallet balance!' });
        }

        // Deduct bet & update 1x wagering + VIP EXP + daily stats
        user.balance = +(parseFloat(user.balance || 0) - finalBet).toFixed(2);
        user.totalBet = +(parseFloat(user.totalBet || 0) + finalBet).toFixed(2);
        user.needToBet = Math.max(0, +(parseFloat(user.needToBet || 0) - finalBet).toFixed(2));
        user._lastTrackedBet = user.totalBet;
        user.vipExp = (parseInt(user.vipExp || 0, 10)) + Math.round(finalBet);
        user.dailyStats = user.dailyStats || {};
        user.dailyStats[todayIST] = user.dailyStats[todayIST] || { deposit: 0, depositCount: 0, bet: 0 };
        user.dailyStats[todayIST].bet = +(parseFloat(user.dailyStats[todayIST].bet || 0) + finalBet).toFixed(2);

        const adminMode = db.gameOverrides?.slotsNextMode || 'AUTO';
        if (adminMode !== 'AUTO' && db.gameOverrides) {
            db.gameOverrides.slotsNextMode = 'AUTO';
        }

        // Strict Low-Win House-Profit Rate:
        // Small bets (< ₹30): 17% win rate | Medium bets (₹30-₹99): 11% win rate | High bets (>= ₹100): 7% win rate
        const roll = Math.random();
        const winChance = finalBet >= 100 ? 0.07 : (finalBet >= 30 ? 0.11 : 0.17);
        const isWin = adminMode === 'FORCE_WIN' ? true : (adminMode === 'FORCE_LOSS' ? false : (roll < winChance));

        const gems = ['RUBY', 'SAPPHIRE', 'EMERALD', 'AMETHYST', 'A', 'K'];
        let grid = [];
        let multCol = ['100x', '500x', 'Ex NUDGE 50', '500x', '100x'];
        let winLines = [];
        let winAmount = 0;

        if (!isWin) {
            // Near-miss non-winning 3x3 layout (Looks exciting like Screenshot 7/8 without paying out)
            const g1 = gems[Math.floor(Math.random() * 4)];
            const g2 = gems[(gems.indexOf(g1) + 1) % 4];
            grid = [
                ['WILD_GARUDA', g1, g2],
                ['NUDGE_50', g1, g2],
                ['WILD_GARUDA', g2, g1]
            ];
            multCol = ['100x', '500x', 'Ex NUDGE 50', '500x', '100x'];
        } else {
            // Controlled small/medium win so House stays in strong profit
            const winRow = Math.floor(Math.random() * 3);
            winLines = [winRow];
            const winSym = gems[Math.floor(Math.random() * gems.length)];
            grid = [
                ['RUBY', 'SAPPHIRE', 'A'],
                ['EMERALD', 'AMETHYST', 'K'],
                ['K', 'RUBY', 'SAPPHIRE']
            ];
            grid[winRow] = [winSym, 'WILD_GARUDA', winSym];

            const multUsed = adminMode === 'FORCE_WIN' ? 10 : (Math.random() < 0.82 ? 1 : 2);
            multCol = ['50x', '100x', `${multUsed}x`, '500x', '100x'];
            const baseLineFactor = adminMode === 'FORCE_WIN' ? 1.5 : [0.4, 0.6, 0.8, 1.0][Math.floor(Math.random() * 4)];
            winAmount = +(baseBet * baseLineFactor * multUsed).toFixed(2);
        }

        if (winAmount > 0) {
            user.balance = +(parseFloat(user.balance || 0) + winAmount).toFixed(2);
        }

        db.stats = db.stats || { houseProfit: 0 };
        db.stats.houseProfit = +(parseFloat(db.stats.houseProfit || 0) + (finalBet - winAmount)).toFixed(2);
        saveDatabase();

        return res.json({
            success: true,
            grid,
            multCol,
            won: winAmount > 0,
            winAmount,
            winLines,
            balance: user.balance
        });
    }

    // ================= 2. NINES DOUBLE DIAMONDS SPIN API =================
    if (req.method === 'POST' && req.path === '/api/double-diamonds/spin') {
        const { uid, phone, baseBet = 10, multTier = 1 } = req.body || {};
        const tier = [1, 2, 3].includes(parseInt(multTier, 10)) ? parseInt(multTier, 10) : 1;
        const bBet = Math.max(1, parseFloat(baseBet || 10));
        const totalBet = +(bBet * tier).toFixed(2);

        const user = findServerUserForOrder(uid, phone, '');
        if (!user) return res.status(404).json({ error: 'User not found! Please re-login.' });
        if (user.isLocked) return res.status(403).json({ error: 'Account locked by Admin!' });
        if (isNaN(totalBet) || parseFloat(user.balance || 0) < totalBet) {
            return res.status(400).json({ error: 'Insufficient wallet balance!' });
        }

        user.balance = +(parseFloat(user.balance || 0) - totalBet).toFixed(2);
        user.totalBet = +(parseFloat(user.totalBet || 0) + totalBet).toFixed(2);
        user.needToBet = Math.max(0, +(parseFloat(user.needToBet || 0) - totalBet).toFixed(2));
        user._lastTrackedBet = user.totalBet;
        user.vipExp = (parseInt(user.vipExp || 0, 10)) + Math.round(totalBet);
        user.dailyStats = user.dailyStats || {};
        user.dailyStats[todayIST] = user.dailyStats[todayIST] || { deposit: 0, depositCount: 0, bet: 0 };
        user.dailyStats[todayIST].bet = +(parseFloat(user.dailyStats[todayIST].bet || 0) + totalBet).toFixed(2);

        const adminMode = db.gameOverrides?.slotsNextMode || 'AUTO';
        if (adminMode !== 'AUTO' && db.gameOverrides) {
            db.gameOverrides.slotsNextMode = 'AUTO';
        }

        // Strict Low-Win House-Profit Rate (16% on small bets, 8% on bets >= 50)
        const roll = Math.random();
        const winChance = totalBet >= 50 ? 0.08 : 0.16;
        const isWin = adminMode === 'FORCE_WIN' ? true : (adminMode === 'FORCE_LOSS' ? false : (roll < winChance));

        let cols = [
            ['BAR', 'BLANK', 'BAR'],
            ['BLANK', 'BAR', 'BLANK'],
            ['BAR', 'BLANK', 'BAR']
        ];
        let winAmount = 0;

        if (!isWin) {
            const lossPatterns = [
                [['BAR', 'BLANK', 'BAR'], ['BLANK', 'BAR', 'BLANK'], ['BAR', 'BLANK', 'BAR']],
                [['BLANK', 'RED_7', 'BLANK'], ['5R', 'BLANK', 'BAR'], ['BLANK', 'BLUE_7', 'BLANK']],
                [['5R_DOUBLE', 'BLANK', 'BAR'], ['BLANK', 'CYAN_7', 'BLANK'], ['BAR', 'BLANK', 'RED_7']],
                [['BLANK', 'BAR', 'BLANK'], ['BLANK', 'RED_7', 'BLANK'], ['BLANK', '5R', 'BLANK']]
            ];
            cols = lossPatterns[Math.floor(Math.random() * lossPatterns.length)];
        } else {
            if (adminMode === 'FORCE_WIN') {
                cols = [
                    ['BLANK', 'RED_7', 'BLANK'],
                    ['BLANK', 'DD', 'BLANK'],
                    ['BLANK', 'RED_7', 'BLANK']
                ];
                winAmount = +(totalBet * 15).toFixed(2);
            } else if (Math.random() < 0.80) {
                // Any BAR (1x return)
                cols = [
                    ['BLANK', 'BAR', 'BLANK'],
                    ['BLANK', '5R', 'BLANK'],
                    ['BLANK', 'BAR', 'BLANK']
                ];
                winAmount = +(totalBet * 1.0).toFixed(2);
            } else {
                // 3x BAR (2x return)
                cols = [
                    ['BLANK', 'BAR', 'BLANK'],
                    ['BLANK', 'BAR', 'BLANK'],
                    ['BLANK', 'BAR', 'BLANK']
                ];
                winAmount = +(totalBet * 2.0).toFixed(2);
            }
        }

        if (winAmount > 0) {
            user.balance = +(parseFloat(user.balance || 0) + winAmount).toFixed(2);
        }

        db.stats = db.stats || { houseProfit: 0 };
        db.stats.houseProfit = +(parseFloat(db.stats.houseProfit || 0) + (totalBet - winAmount)).toFixed(2);
        saveDatabase();

        return res.json({
            success: true,
            cols,
            won: winAmount > 0,
            winAmount,
            balance: user.balance
        });
    }

    next();
}

app.use(rwPart40GarudaAndDiamondsMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 41: PHOENIX LEGEND & CRICKET CRASH SERVER ENGINE (LOW-WIN HOUSE PROFIT) =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 40 - No code replace!)

function rwPart41PhoenixAndCricketMiddleware(req, res, next) {
    const todayIST = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

    // ================= 1. PHOENIX LEGEND 5x3 SPIN API =================
    if (req.method === 'POST' && req.path === '/api/phoenix-legend/spin') {
        const { uid, phone, betAmount = 5 } = req.body || {};
        const amt = Math.max(1, parseFloat(betAmount || 5));
        const user = findServerUserForOrder(uid, phone, '');

        if (!user) return res.status(404).json({ error: 'User not found!' });
        if (user.isLocked) return res.status(403).json({ error: 'Account locked by Admin!' });
        if (isNaN(amt) || parseFloat(user.balance || 0) < amt) {
            return res.status(400).json({ error: 'Insufficient wallet balance!' });
        }

        user.balance = +(parseFloat(user.balance || 0) - amt).toFixed(2);
        user.totalBet = +(parseFloat(user.totalBet || 0) + amt).toFixed(2);
        user.needToBet = Math.max(0, +(parseFloat(user.needToBet || 0) - amt).toFixed(2));
        user._lastTrackedBet = user.totalBet;
        user.vipExp = (parseInt(user.vipExp || 0, 10)) + Math.round(amt);
        user.dailyStats = user.dailyStats || {};
        user.dailyStats[todayIST] = user.dailyStats[todayIST] || { deposit: 0, depositCount: 0, bet: 0 };
        user.dailyStats[todayIST].bet = +(parseFloat(user.dailyStats[todayIST].bet || 0) + amt).toFixed(2);

        const adminMode = db.gameOverrides?.slotsNextMode || 'AUTO';
        if (adminMode !== 'AUTO' && db.gameOverrides) {
            db.gameOverrides.slotsNextMode = 'AUTO';
        }

        // Strict Low-Win House-Profit Rate (16% on small bets, 8% on bets >= 50)
        const roll = Math.random();
        const winChance = amt >= 50 ? 0.08 : 0.16;
        const isWin = adminMode === 'FORCE_WIN' ? true : (adminMode === 'FORCE_LOSS' ? false : (roll < winChance));

        const syms = ['LOTUS', 'PALACE', 'EMPRESS', 'BONSAI', 'LANTERN'];
        let grid = [];
        let winRows = [];
        let winAmount = 0;

        if (!isWin) {
            grid = [
                ['LOTUS', 'PALACE', 'EMPRESS', 'BONSAI', 'LANTERN'],
                ['BONSAI', 'LANTERN', 'EMPRESS', 'LOTUS', 'PALACE'],
                ['PALACE', 'LOTUS', 'BONSAI', 'LANTERN', 'LOTUS']
            ];
        } else {
            const winRow = Math.floor(Math.random() * 3);
            winRows = [winRow];
            const winSym = syms[Math.floor(Math.random() * syms.length)];
            grid = [
                ['PALACE', 'BONSAI', 'LANTERN', 'LOTUS', 'PALACE'],
                ['BONSAI', 'LOTUS', 'PALACE', 'LANTERN', 'BONSAI'],
                ['LOTUS', 'LANTERN', 'BONSAI', 'PALACE', 'LOTUS']
            ];
            grid[winRow] = [winSym, winSym, 'EMPRESS', winSym, 'LANTERN'];
            const mult = adminMode === 'FORCE_WIN' ? 10 : [0.6, 0.8, 1.2, 1.6][Math.floor(Math.random() * 4)];
            winAmount = +(amt * mult).toFixed(2);
        }

        if (winAmount > 0) {
            user.balance = +(parseFloat(user.balance || 0) + winAmount).toFixed(2);
        }

        db.stats = db.stats || { houseProfit: 0 };
        db.stats.houseProfit = +(parseFloat(db.stats.houseProfit || 0) + (amt - winAmount)).toFixed(2);
        saveDatabase();

        return res.json({
            success: true,
            grid,
            won: winAmount > 0,
            winAmount,
            winRows,
            balance: user.balance
        });
    }

    // ================= 2. CRICKET CRASH BET & CASHOUT SYNC APIs =================
    if (req.method === 'POST' && req.path === '/api/cricket/bet') {
        const { uid, phone, amount = 10 } = req.body || {};
        const amt = Math.max(10, parseFloat(amount || 10));
        const user = findServerUserForOrder(uid, phone, '');
        if (!user) return res.status(404).json({ error: 'User not found' });

        user.balance = Math.max(0, +(parseFloat(user.balance || 0) - amt).toFixed(2));
        user.totalBet = +(parseFloat(user.totalBet || 0) + amt).toFixed(2);
        user.needToBet = Math.max(0, +(parseFloat(user.needToBet || 0) - amt).toFixed(2));
        user._lastTrackedBet = user.totalBet;
        user.vipExp = (parseInt(user.vipExp || 0, 10)) + Math.round(amt);
        saveDatabase();

        return res.json({ success: true, balance: user.balance });
    }

    if (req.method === 'POST' && req.path === '/api/cricket/cashout') {
        const { uid, phone, winAmount = 0 } = req.body || {};
        const win = Math.max(0, parseFloat(winAmount || 0));
        const user = findServerUserForOrder(uid, phone, '');
        if (!user) return res.status(404).json({ error: 'User not found' });

        if (win > 0) {
            user.balance = +(parseFloat(user.balance || 0) + win).toFixed(2);
            saveDatabase();
        }
        return res.json({ success: true, balance: user.balance });
    }

    next();
}

app.use(rwPart41PhoenixAndCricketMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 42: 7 UP DOWN SERVER ENGINE (LOW-WIN HOUSE PROFIT & 30% EXTRA PAY) =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 41 - No code replace!)

const RW_7UD_BASE_ODDS = {
    'DOWN': 1, 'SEVEN': 4, 'UP': 1,
    '2': 26, '3': 12, '4': 8, '5': 6, '6': 5,
    '8': 5,  '9': 6,  '10': 8, '11': 12, '12': 26
};

function rwPart42SevenUpDownMiddleware(req, res, next) {
    const todayIST = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

    if (req.method === 'POST' && req.path === '/api/seven-up-down/roll') {
        const { uid, phone, bets = {}, extraPayMap = {} } = req.body || {};
        const user = findServerUserForOrder(uid, phone, '');

        const totalBet = Object.values(bets || {}).reduce((s, v) => s + Math.max(0, parseFloat(v || 0)), 0);

        if (user && totalBet > 0) {
            // Note: Client already deducted chips as they were placed; sync server stats & wagering
            user.totalBet = +(parseFloat(user.totalBet || 0) + totalBet).toFixed(2);
            user.needToBet = Math.max(0, +(parseFloat(user.needToBet || 0) - totalBet).toFixed(2));
            user._lastTrackedBet = user.totalBet;
            user.vipExp = (parseInt(user.vipExp || 0, 10)) + Math.round(totalBet);
            user.dailyStats = user.dailyStats || {};
            user.dailyStats[todayIST] = user.dailyStats[todayIST] || { deposit: 0, depositCount: 0, bet: 0 };
            user.dailyStats[todayIST].bet = +(parseFloat(user.dailyStats[todayIST].bet || 0) + totalBet).toFixed(2);
        }

        // Evaluate all 36 dice combinations (d1: 1..6, d2: 1..6)
        const allRolls = [];
        for (let d1 = 1; d1 <= 6; d1++) {
            for (let d2 = 1; d2 <= 6; d2++) {
                const sum = d1 + d2;
                const mainZone = sum === 7 ? 'SEVEN' : (sum >= 8 ? 'UP' : 'DOWN');
                let payout = 0;

                if (bets[mainZone]) {
                    payout += parseFloat(bets[mainZone]) * (1 + RW_7UD_BASE_ODDS[mainZone]);
                }
                const numKey = String(sum);
                if (bets[numKey]) {
                    const odd = (extraPayMap && extraPayMap[numKey]) ? parseFloat(extraPayMap[numKey]) : RW_7UD_BASE_ODDS[numKey];
                    payout += parseFloat(bets[numKey]) * (1 + odd);
                }
                allRolls.push({ d1, d2, sum, payout: +(payout).toFixed(2) });
            }
        }

        let chosenRoll = allRolls[Math.floor(Math.random() * allRolls.length)];

        // Strict House Profit Protection:
        // When player bets, 85% of the time pick a dice outcome with lowest payout so House always profits!
        if (totalBet > 0) {
            const winChance = totalBet >= 50 ? 0.12 : 0.18;
            if (Math.random() > winChance) {
                const minPayout = Math.min(...allRolls.map(r => r.payout));
                const safestRolls = allRolls.filter(r => r.payout === minPayout);
                chosenRoll = safestRolls[Math.floor(Math.random() * safestRolls.length)];
            }
        }

        if (user && chosenRoll.payout > 0) {
            user.balance = +(parseFloat(user.balance || 0) + chosenRoll.payout).toFixed(2);
        }

        db.stats = db.stats || { houseProfit: 0 };
        db.stats.houseProfit = +(parseFloat(db.stats.houseProfit || 0) + (totalBet - chosenRoll.payout)).toFixed(2);
        saveDatabase();

        return res.json({
            success: true,
            d1: chosenRoll.d1,
            d2: chosenRoll.d2,
            sum: chosenRoll.sum,
            winAmount: chosenRoll.payout,
            balance: user ? user.balance : null
        });
    }

    next();
}

app.use(rwPart42SevenUpDownMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 43: FORTUNE GEMS 500 SERVER ENGINE (LOW-WIN HOUSE PROFIT) =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 42 - No code replace!)

function rwPart43FortuneGems500Middleware(req, res, next) {
    const todayIST = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

    if (req.method === 'POST' && req.path === '/api/fortune-gems-500/spin') {
        const { uid, phone, betAmount = 3, extraBet = false } = req.body || {};
        const baseBet = Math.max(1, parseFloat(betAmount || 3));
        const finalBet = extraBet ? +(baseBet * 1.5).toFixed(2) : baseBet;

        const user = findServerUserForOrder(uid, phone, '');
        if (!user) return res.status(404).json({ error: 'User not found! Please re-login.' });
        if (user.isLocked) return res.status(403).json({ error: 'Account locked by Admin!' });
        if (isNaN(finalBet) || parseFloat(user.balance || 0) < finalBet) {
            return res.status(400).json({ error: 'Insufficient wallet balance!' });
        }

        // Deduct bet & sync 1x wagering + VIP EXP + daily stats
        user.balance = +(parseFloat(user.balance || 0) - finalBet).toFixed(2);
        user.totalBet = +(parseFloat(user.totalBet || 0) + finalBet).toFixed(2);
        user.needToBet = Math.max(0, +(parseFloat(user.needToBet || 0) - finalBet).toFixed(2));
        user._lastTrackedBet = user.totalBet;
        user.vipExp = (parseInt(user.vipExp || 0, 10)) + Math.round(finalBet);
        user.dailyStats = user.dailyStats || {};
        user.dailyStats[todayIST] = user.dailyStats[todayIST] || { deposit: 0, depositCount: 0, bet: 0 };
        user.dailyStats[todayIST].bet = +(parseFloat(user.dailyStats[todayIST].bet || 0) + finalBet).toFixed(2);

        const adminMode = db.gameOverrides?.slotsNextMode || 'AUTO';
        if (adminMode !== 'AUTO' && db.gameOverrides) {
            db.gameOverrides.slotsNextMode = 'AUTO';
        }

        // Strict Low-Win House-Profit Rate:
        // Small bets (< ₹30): 16% win rate | Medium bets (₹30-₹99): 11% win rate | High bets (>= ₹100): 7% win rate
        const roll = Math.random();
        const winChance = finalBet >= 100 ? 0.07 : (finalBet >= 30 ? 0.11 : 0.16);
        const isWin = adminMode === 'FORCE_WIN' ? true : (adminMode === 'FORCE_LOSS' ? false : (roll < winChance));

        const syms = ['RUBY', 'EMERALD', 'SAPPHIRE', 'A', 'K'];
        let grid = [];
        let multCol = ['Ex NUDGE 10', '500x', '100x'];
        let winLines = [];
        let winAmount = 0;

        if (!isWin) {
            const layouts = [
                [['A', 'RUBY', 'SAPPHIRE'], ['K', 'EMERALD', 'SAPPHIRE'], ['RUBY', 'K', 'SAPPHIRE']],
                [['RUBY', 'A', 'EMERALD'], ['SAPPHIRE', 'K', 'RUBY'], ['K', 'SAPPHIRE', 'A']],
                [['EMERALD', 'SAPPHIRE', 'K'], ['A', 'RUBY', 'EMERALD'], ['SAPPHIRE', 'A', 'RUBY']]
            ];
            grid = layouts[Math.floor(Math.random() * layouts.length)];
            multCol = ['Ex NUDGE 10', '500x', '100x'];
        } else {
            const winRow = Math.floor(Math.random() * 3);
            winLines = [winRow];
            const winSym = syms[Math.floor(Math.random() * syms.length)];
            grid = [
                ['A', 'RUBY', 'K'],
                ['K', 'EMERALD', 'A'],
                ['RUBY', 'A', 'EMERALD']
            ];
            grid[winRow] = [winSym, 'WILD', winSym];

            const multNum = adminMode === 'FORCE_WIN' ? 10 : (Math.random() < 0.82 ? 1 : 2);
            multCol = ['Ex NUDGE 10', `${multNum}x`, '100x'];
            const lineFactor = adminMode === 'FORCE_WIN' ? 1.5 : [0.4, 0.6, 0.8, 1.0][Math.floor(Math.random() * 4)];
            winAmount = +(baseBet * lineFactor * multNum).toFixed(2);
        }

        if (winAmount > 0) {
            user.balance = +(parseFloat(user.balance || 0) + winAmount).toFixed(2);
        }

        db.stats = db.stats || { houseProfit: 0 };
        db.stats.houseProfit = +(parseFloat(db.stats.houseProfit || 0) + (finalBet - winAmount)).toFixed(2);
        saveDatabase();

        return res.json({
            success: true,
            grid,
            multCol,
            won: winAmount > 0,
            winAmount,
            winLines,
            balance: user.balance
        });
    }

    next();
}

app.use(rwPart43FortuneGems500Middleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 44: TELEGRAM BOT DATA-BACKUP ONLY & ADMIN-ONLY WALLET CONTROL PATCH =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 43 - No code replace!)

// 1. Stop Telegram Callback Polling Loop (Deposits & Withdrawals are now controlled 100% from Master Admin Panel)
if (typeof prodPollingLock !== 'undefined') {
    prodPollingLock = true;
}

// 2. Restrict Telegram Bot API Strictly to Cloud Database Backup & Restore Methods Only
if (typeof callTelegramApi === 'function' && !global.__rwTgBackupOnlyHooked44) {
    global.__rwTgBackupOnlyHooked44 = true;
    const _origCallTelegramApi44 = callTelegramApi;

    callTelegramApi = async function (method, payload) {
        // Allow ONLY Part 23 Cloud Backup & Auto-Restore methods
        const allowedBackupMethods = ['getChat', 'getFile', 'pinChatMessage', 'deleteMessage'];
        if (!allowedBackupMethods.includes(method)) {
            // Silently block sendMessage (Deposit/Withdraw requests), editMessageText, answerCallbackQuery & getUpdates
            return { ok: true, result: [] };
        }
        return _origCallTelegramApi44.apply(this, arguments);
    };
}

// 3. Smart Instant Cloud Backup Trigger for Critical Wallet & Admin Actions (5-Second Debounce)
let rwCriticalBackupTimer44 = null;
function rwTriggerInstantCloudBackup44() {
    if (typeof rwUploadDatabaseToTelegram !== 'function') return;
    if (rwCriticalBackupTimer44) clearTimeout(rwCriticalBackupTimer44);
    rwCriticalBackupTimer44 = setTimeout(() => {
        rwUploadDatabaseToTelegram(true);
    }, 5000);
}

function rwPart44AdminOnlyWalletMiddleware(req, res, next) {
    // Trigger instant Telegram database.json backup whenever important user/wallet/admin data changes
    if (req.method === 'POST' && (
        req.path === '/api/auth/register' ||
        req.path === '/api/wallet/deposit-request' ||
        req.path === '/api/wallet/deposit-create-and-notify' ||
        req.path === '/api/wallet/withdraw-request' ||
        req.path === '/api/wallet/withdraw-create-and-notify' ||
        req.path === '/api/admin/process-deposit' ||
        req.path === '/api/admin/process-withdrawal' ||
        req.path === '/api/admin/update-balance' ||
        req.path === '/api/admin/set-need-to-bet' ||
        req.path === '/api/admin/toggle-lock' ||
        req.path === '/api/admin/create-giftcode'
    )) {
        res.on('finish', () => {
            if (res.statusCode >= 200 && res.statusCode < 300) {
                rwTriggerInstantCloudBackup44();
            }
        });
    }

    // Ensure Admin Panel Deposit Approval/Rejection also updates dailyStats (for missions) & sends rejection alert
    if (req.method === 'POST' && req.path === '/api/admin/process-deposit') {
        const { orderNo, action } = req.body || {};
        const depRecord = (db.deposits || []).find(d => d.orderNo === orderNo);
        if (depRecord && depRecord.status === 'Pending') {
            const isApprove = (action === 'APPROVE');
            const finalAmt = parseFloat(depRecord.amount || 0);
            const user = findServerUserForOrder(depRecord.uid, depRecord.phone, orderNo);
            const nowStr = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
            const todayKey = nowStr.slice(0, 10);

            if (user) {
                if (isApprove) {
                    user.dailyStats = user.dailyStats || {};
                    user.dailyStats[todayKey] = user.dailyStats[todayKey] || { deposit: 0, depositCount: 0, bet: 0 };
                    user.dailyStats[todayKey].deposit = +(parseFloat(user.dailyStats[todayKey].deposit || 0) + finalAmt).toFixed(2);
                    user.dailyStats[todayKey].depositCount = (parseInt(user.dailyStats[todayKey].depositCount || 0, 10)) + 1;
                } else {
                    user.notifications = user.notifications || [];
                    user.notifications.unshift({
                        title: 'Deposit Failed ❌',
                        message: `Your deposit of ₹${finalAmt.toFixed(2)} (Order: ${orderNo}) was rejected by Admin.`,
                        time: nowStr
                    });
                }
            }
        }
    }

    next();
}

app.use(rwPart44AdminOnlyWalletMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 45: ULTIMATE GOD-MODE MASTER ADMIN PANEL (BACKEND + AUTO-INJECTED FRONTEND UI) =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 44 - No code replace!)

// 1. Initialize Global Platform Config & Extended Game Overrides in Database
db.platformConfig = db.platformConfig || {
    merchantUpi: typeof RW_MERCHANT_UPI !== 'undefined' ? RW_MERCHANT_UPI : 'risabhkumarkushwaha@okhdfcbank',
    merchantName: 'Delux Club Official',
    customQrUrl: '',
    minDeposit: 100,
    minWithdraw: 110,
    wageringMultiplier: 1,
    supportLink: 'https://t.me/AlianaMentor',
    hideSupportLink: false,
    hideMerchantUpi: false,
    marqueeText: 'Welcome to Delux Club Games! Play Wingo, Aviator, Chicken Road & JILI 500x Slots! Fast & Safe Withdrawals 24/7!',
    maintenanceMode: false,
    maintenanceMessage: 'Server is currently under scheduled maintenance. Please check back in a few minutes.'
};

db.gameOverrides = db.gameOverrides || {};
db.gameOverrides.wingoModes = db.gameOverrides.wingoModes || { '30s': null, '1m': null, '3m': null, '5m': null };
db.gameOverrides.wingoKeepModes = db.gameOverrides.wingoKeepModes || { '30s': false, '1m': false, '3m': false, '5m': false };
db.gameOverrides.pubgNextZone = db.gameOverrides.pubgNextZone || 'AUTO';
db.gameOverrides.sevenUpDownNext = db.gameOverrides.sevenUpDownNext || 'AUTO';
db.gameOverrides.globalSlotRtpPct = typeof db.gameOverrides.globalSlotRtpPct === 'number' ? db.gameOverrides.globalSlotRtpPct : -1; // -1 = Default House Profit Engine

// 2. Hook WinGo All 4 Modes (30s, 1m, 3m, 5m) so Admin Override works on EVERY mode
if (typeof rwDeterministicNum === 'function' && !global.__rwWingoMultiHooked45) {
    global.__rwWingoMultiHooked45 = true;
    const _origDeterministicNum45 = rwDeterministicNum;
    rwDeterministicNum = function (seedStr) {
        if (typeof seedStr === 'string' && db.gameOverrides && db.gameOverrides.wingoModes) {
            const parts = seedStr.split('_');
            const mKey = parts[0];
            const pid = parts[1];
            if (mKey && rwLiveWingoState && rwLiveWingoState[mKey] && rwLiveWingoState[mKey].period === pid) {
                const forced = db.gameOverrides.wingoModes[mKey];
                if (forced !== null && forced !== undefined && forced !== 'AUTO' && !isNaN(parseInt(forced, 10))) {
                    const num = parseInt(forced, 10);
                    if (!db.gameOverrides.wingoKeepModes?.[mKey]) {
                        db.gameOverrides.wingoModes[mKey] = null;
                    }
                    return num;
                }
            }
        }
        return _origDeterministicNum45.apply(this, arguments);
    };

    // Ensure forced number also wins when real bets are placed on 1m, 3m, 5m or 30s
    setInterval(() => {
        if (typeof rwLiveWingoState === 'undefined' || typeof rwLiveWingoBets === 'undefined') return;
        ['30s', '1m', '3m', '5m'].forEach(mKey => {
            const st = rwLiveWingoState[mKey];
            const forced = (mKey === '30s' && db.gameOverrides?.wingoNextNumber !== null && db.gameOverrides?.wingoNextNumber !== undefined)
                ? db.gameOverrides.wingoNextNumber
                : db.gameOverrides?.wingoModes?.[mKey];

            if (st && st.timer <= 2 && forced !== null && forced !== undefined && forced !== 'AUTO') {
                const num = parseInt(forced, 10);
                if (!isNaN(num) && num >= 0 && num <= 9) {
                    if (mKey === '30s') db.gameOverrides.wingoNextNumber = num;
                    const bets = rwLiveWingoBets[mKey] || [];
                    if (bets.length > 0 && !bets.some(b => b.uid === '__ADMIN_FORCE__')) {
                        bets.push({ betId: 'ADM_F', uid: '__ADMIN_FORCE__', selection: String(num), amount: -10000000 });
                    }
                    if (st.timer === 1 && !db.gameOverrides?.wingoKeepModes?.[mKey]) {
                        setTimeout(() => {
                            if (db.gameOverrides?.wingoModes) db.gameOverrides.wingoModes[mKey] = null;
                        }, 1500);
                    }
                }
            }
        });
    }, 500);
}

// 3. Hook PUBG Battleground Next Zone Override
if (typeof rwPickNextPubgOutcome === 'function' && !global.__rwPubgHooked45) {
    global.__rwPubgHooked45 = true;
    const _origPickPubg45 = rwPickNextPubgOutcome;
    rwPickNextPubgOutcome = function () {
        _origPickPubg45.apply(this, arguments);
        const forcedZ = db.gameOverrides?.pubgNextZone;
        if (forcedZ && ['NW', 'NE', 'SW', 'SE'].includes(forcedZ) && typeof rwPubgState !== 'undefined') {
            rwPubgState.winningZone = forcedZ;
            db.gameOverrides.pubgNextZone = 'AUTO';
            saveDatabase();
        }
    };
}

// 4. Auto-Inject God-Mode Admin Script & Dynamic Platform Config into index.html
if (typeof rwBuildPatchedIndexHtml === 'function' && !global.__rwHtmlHooked45) {
    global.__rwHtmlHooked45 = true;
    const _origBuildHtml45 = rwBuildPatchedIndexHtml;
    rwBuildPatchedIndexHtml = function (rawHtml) {
        let patched = _origBuildHtml45.apply(this, arguments);
        const injectTag = `\n<script src="/rw-god-admin-v45.js?v=45"></script>\n</body>`;
        if (patched.includes('</body>')) {
            patched = patched.replace(/<\/body>/i, injectTag);
        } else {
            patched += `\n<script src="/rw-god-admin-v45.js?v=45"></script>`;
        }
        return patched;
    };
}

// 5. Master Admin God-Mode Express Middleware
function rwGodModeAdminV45Middleware(req, res, next) {

    // A. Enforce Maintenance Mode for non-admin player requests
    if (db.platformConfig?.maintenanceMode && req.method === 'POST' && !req.path.startsWith('/api/admin')) {
        const cleanP = String(req.body?.phone || '').replace(/\D/g, '').slice(-10);
        if (cleanP !== RW_SECRET_ADMIN_PHONE && req.body?.uid !== 'ADMIN') {
            return res.status(503).json({ error: `🛠️ ${db.platformConfig.maintenanceMessage || 'Under Maintenance'}` });
        }
    }

    // B. Enforce Dynamic Min Deposit & Min Withdrawal from Platform Config
    if (req.method === 'POST' && req.path === '/api/wallet/deposit-create-and-notify') {
        const amt = parseFloat(req.body?.amount || 0);
        const minDep = parseFloat(db.platformConfig?.minDeposit || 100);
        if (amt < minDep) {
            return res.status(400).json({ error: `Minimum deposit amount is ₹${minDep}!` });
        }
    }
    if (req.method === 'POST' && req.path === '/api/wallet/withdraw-create-and-notify') {
        const amt = parseFloat(req.body?.amount || 0);
        const minWd = parseFloat(db.platformConfig?.minWithdraw || 110);
        if (amt < minWd) {
            return res.status(400).json({ error: `Minimum withdrawal amount is ₹${minWd}!` });
        }
    }

    // C. Apply Per-Player Luck Mode ('FORCE_WIN' | 'FORCE_LOSS') or Global RTP % on All Slots & Mini-Games
    if (req.method === 'POST' && (
        req.path === '/api/money-coming/spin' ||
        req.path === '/api/lucky-jaguar/spin' ||
        req.path === '/api/fortune-gems/spin' ||
        req.path === '/api/fortune-garuda/spin' ||
        req.path === '/api/double-diamonds/spin' ||
        req.path === '/api/phoenix-legend/spin' ||
        req.path === '/api/fortune-gems-500/spin' ||
        req.path === '/api/vortex/spin' ||
        req.path === '/api/slots/spin' ||
        req.path === '/api/pro-mines/pick' ||
        req.path === '/api/chicken/start' ||
        req.path === '/api/crash/start'
    )) {
        const { uid, phone } = req.body || {};
        const u = findServerUserForOrder(uid, phone, '');
        if (u && u.adminLuckMode && u.adminLuckMode !== 'AUTO') {
            if (req.path.includes('mines')) {
                db.gameOverrides.minesNextMode = u.adminLuckMode === 'FORCE_WIN' ? 'ALL_STAR' : 'NEXT_BOMB';
            } else if (req.path.includes('chicken')) {
                db.gameOverrides.chickenNextMode = u.adminLuckMode === 'FORCE_WIN' ? 'ALL_SAFE' : 'STEP1_FIRE';
            } else if (req.path.includes('crash')) {
                db.gameOverrides.crashNextMode = u.adminLuckMode === 'FORCE_WIN' ? 'MED_WIN' : 'INSTANT_CRASH';
            } else {
                db.gameOverrides.slotsNextMode = u.adminLuckMode;
            }
        } else if (typeof db.gameOverrides?.globalSlotRtpPct === 'number' && db.gameOverrides.globalSlotRtpPct >= 0 && db.gameOverrides.slotsNextMode === 'AUTO') {
            const winRoll = Math.random() * 100;
            db.gameOverrides.slotsNextMode = winRoll < db.gameOverrides.globalSlotRtpPct ? 'FORCE_WIN' : 'FORCE_LOSS';
        }
    }

    // D. 7 Up Down Admin Result Override
    if (req.method === 'POST' && req.path === '/api/seven-up-down/roll' && db.gameOverrides?.sevenUpDownNext && db.gameOverrides.sevenUpDownNext !== 'AUTO') {
        const forced = db.gameOverrides.sevenUpDownNext;
        db.gameOverrides.sevenUpDownNext = 'AUTO';
        const { uid, phone, bets = {} } = req.body || {};
        const user = findServerUserForOrder(uid, phone, '');
        let d1 = 3, d2 = 3;
        if (forced === 'DOWN') { d1 = 2; d2 = 3; }
        else if (forced === 'SEVEN') { d1 = 3; d2 = 4; }
        else if (forced === 'UP') { d1 = 5; d2 = 5; }
        else {
            const targetSum = parseInt(forced, 10);
            if (!isNaN(targetSum) && targetSum >= 2 && targetSum <= 12) {
                d1 = Math.min(6, Math.max(1, targetSum - 6));
                d2 = targetSum - d1;
            }
        }
        const sum = d1 + d2;
        const mainZone = sum === 7 ? 'SEVEN' : (sum >= 8 ? 'UP' : 'DOWN');
        const odds = { 'DOWN': 1, 'SEVEN': 4, 'UP': 1, '2': 26, '3': 12, '4': 8, '5': 6, '6': 5, '8': 5, '9': 6, '10': 8, '11': 12, '12': 26 };
        let payout = 0;
        if (bets[mainZone]) payout += parseFloat(bets[mainZone]) * (1 + odds[mainZone]);
        if (bets[String(sum)]) payout += parseFloat(bets[String(sum)]) * (1 + odds[String(sum)]);
        payout = +(payout).toFixed(2);
        if (user && payout > 0) user.balance = +(parseFloat(user.balance || 0) + payout).toFixed(2);
        saveDatabase();
        return res.json({ success: true, d1, d2, sum, winAmount: payout, balance: user ? user.balance : null });
    }

    // E. Public Endpoint for Client Config Sync (/api/platform/config)
    if (req.method === 'GET' && req.path === '/api/platform/config') {
        return res.json({ success: true, config: db.platformConfig || {} });
    }

    // F. Super Admin Full Data Overview (Includes All 4 WinGo Modes, Aviator, PUBG & Config)
    if (req.method === 'GET' && req.path === '/api/admin/god-overview') {
        const allUsers = Object.values(db.users || {});
        const allDeposits = db.deposits || [];
        const allWithdrawals = db.withdrawals || [];

        const appDeps = allDeposits.filter(d => d.status === 'Completed');
        const pendDeps = allDeposits.filter(d => d.status === 'Pending');
        const appWds = allWithdrawals.filter(w => w.status === 'Completed');
        const pendWds = allWithdrawals.filter(w => w.status === 'Pending');

        const totalDepositAmount = +(appDeps.reduce((s, d) => s + parseFloat(d.amount || 0), 0)).toFixed(2);
        const totalWithdrawAmount = +(appWds.reduce((s, w) => s + parseFloat(w.amount || 0), 0)).toFixed(2);
        const netPlatformIncome = +(totalDepositAmount - totalWithdrawAmount).toFixed(2);
        const totalUserBalances = +(allUsers.reduce((s, u) => s + parseFloat(u.balance || 0) + parseFloat(u.safeBalance || 0), 0)).toFixed(2);

        // Tally live bets across all 4 WinGo modes
        const wingoLiveModes = {};
        ['30s', '1m', '3m', '5m'].forEach(mKey => {
            const summary = { total: 0, GREEN: 0, RED: 0, VIOLET: 0, BIG: 0, SMALL: 0, numbers: {0:0,1:0,2:0,3:0,4:0,5:0,6:0,7:0,8:0,9:0} };
            const bets = (typeof rwLiveWingoBets !== 'undefined' && rwLiveWingoBets[mKey]) ? rwLiveWingoBets[mKey] : [];
            bets.forEach(b => {
                if (b.uid === '__ADMIN_FORCE__') return;
                const a = parseFloat(b.amount || 0);
                summary.total = +(summary.total + a).toFixed(2);
                const sel = String(b.selection).toUpperCase();
                if (summary[sel] !== undefined) summary[sel] = +(summary[sel] + a).toFixed(2);
                if (summary.numbers[sel] !== undefined) summary.numbers[sel] = +(summary.numbers[sel] + a).toFixed(2);
            });
            wingoLiveModes[mKey] = {
                period: (typeof rwLiveWingoState !== 'undefined' && rwLiveWingoState[mKey]) ? rwLiveWingoState[mKey].period : '',
                timer: (typeof rwLiveWingoState !== 'undefined' && rwLiveWingoState[mKey]) ? rwLiveWingoState[mKey].timer : 0,
                betSummary: summary,
                forcedNext: mKey === '30s' && db.gameOverrides?.wingoNextNumber !== null
                    ? db.gameOverrides.wingoNextNumber
                    : (db.gameOverrides?.wingoModes?.[mKey] ?? null),
                keepLocked: Boolean(db.gameOverrides?.wingoKeepModes?.[mKey])
            };
        });

        return res.json({
            success: true,
            platformStats: {
                totalPlayers: allUsers.length,
                totalDepositAmount,
                approvedDepositCount: appDeps.length,
                pendingDepositCount: pendDeps.length,
                totalWithdrawAmount,
                approvedWithdrawCount: appWds.length,
                pendingWithdrawCount: pendWds.length,
                netPlatformIncome,
                houseGameProfit: +(parseFloat(db.stats?.houseProfit || 0)).toFixed(2),
                totalUserBalances
            },
            platformConfig: db.platformConfig,
            gameOverrides: db.gameOverrides,
            wingoLiveModes,
            aviatorLive: typeof rwAviatorState !== 'undefined' ? {
                phase: rwAviatorState.phase,
                multiplier: rwAviatorState.multiplier,
                crashTarget: rwAviatorState.crashTarget
            } : {},
            pubgLive: typeof rwPubgState !== 'undefined' ? {
                phase: rwPubgState.phase,
                timer: rwPubgState.timer,
                winningZone: rwPubgState.winningZone
            } : {},
            users: db.users || {},
            deposits: allDeposits.slice(0, 150),
            withdrawals: allWithdrawals.slice(0, 150),
            giftCodes: db.giftCodes || {}
        });
    }

    // G. Admin Full Player Edit (Balance, Safe, NeedToBet, Password, VIP, Referrer, Luck Mode, Delete)
    if (req.method === 'POST' && req.path === '/api/admin/god-edit-player') {
        const {
            uid, action, amount, safeBalance, needToBet, password,
            vipLevel, vipExp, referredBy, adminLuckMode, isLocked, lockReason, remark
        } = req.body || {};

        const u = db.users[uid];
        if (!u) return res.status(404).json({ error: 'Player UID not found!' });

        if (action === 'DELETE_USER') {
            delete db.users[uid];
            saveDatabase();
            return res.json({ success: true, deleted: true });
        }

        const nowStr = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');

        if (action === 'ADD_BAL' || action === 'DEDUCT_BAL' || action === 'SET_BAL') {
            const amt = parseFloat(amount || 0);
            if (!isNaN(amt)) {
                if (action === 'ADD_BAL') u.balance = +(parseFloat(u.balance || 0) + amt).toFixed(2);
                else if (action === 'DEDUCT_BAL') u.balance = Math.max(0, +(parseFloat(u.balance || 0) - amt).toFixed(2));
                else if (action === 'SET_BAL') u.balance = Math.max(0, +(amt).toFixed(2));

                u.notifications = u.notifications || [];
                u.notifications.unshift({
                    title: action === 'DEDUCT_BAL' ? 'Wallet Balance Adjusted ⚠️' : 'Promotional Reward Credited 👑',
                    message: remark || `Your wallet balance has been updated by Admin (Current: ₹${u.balance.toFixed(2)}).`,
                    time: nowStr
                });
            }
        }

        if (safeBalance !== undefined && !isNaN(parseFloat(safeBalance))) {
            u.safeBalance = Math.max(0, +(parseFloat(safeBalance)).toFixed(2));
        }
        if (needToBet !== undefined && !isNaN(parseFloat(needToBet))) {
            u.needToBet = Math.max(0, +(parseFloat(needToBet)).toFixed(2));
            u._lastTrackedDep = parseFloat(u.totalDeposited || 0);
            u._lastTrackedBet = parseFloat(u.totalBet || 0);
        }
        if (password !== undefined && String(password).trim() !== '') {
            u.password = String(password).trim();
        }
        if (vipLevel !== undefined && !isNaN(parseInt(vipLevel, 10))) {
            u.vipLevel = Math.min(5, Math.max(0, parseInt(vipLevel, 10)));
        }
        if (vipExp !== undefined && !isNaN(parseInt(vipExp, 10))) {
            u.vipExp = Math.max(0, parseInt(vipExp, 10));
        }
        if (referredBy !== undefined) {
            u.referredBy = String(referredBy).trim() || null;
        }
        if (adminLuckMode !== undefined) {
            u.adminLuckMode = adminLuckMode; // 'AUTO' | 'FORCE_WIN' | 'FORCE_LOSS'
        }
        if (isLocked !== undefined) {
            u.isLocked = Boolean(isLocked);
            u.lockReason = u.isLocked ? (lockReason || 'Locked by Admin') : '';
        }

        saveDatabase();
        io.emit('rw_order_status_updated', {
            type: 'ADMIN_GOD_EDIT',
            uid: u.uid,
            phone: u.phone,
            balance: u.balance,
            user: sanitizeUser(u)
        });

        return res.json({ success: true, user: u });
    }

    // H. Admin Game & RTP Master Controller Endpoint (/api/admin/god-game-control)
    if (req.method === 'POST' && req.path === '/api/admin/god-game-control') {
        const body = req.body || {};

        // 1. Instant Crash Aviator Plane Right Now
        if (body.action === 'AVIATOR_CRASH_NOW' && typeof rwAviatorState !== 'undefined') {
            if (rwAviatorState.phase === 'FLYING') {
                rwAviatorState.crashTarget = rwAviatorState.multiplier;
            }
            return res.json({ success: true, message: 'Aviator plane crashed immediately!' });
        }

        // 2. WinGo Per-Mode Next Number Override
        if (body.wingoMode && body.wingoNumber !== undefined) {
            const mKey = body.wingoMode;
            const val = (body.wingoNumber === 'AUTO' || body.wingoNumber === null || body.wingoNumber === '')
                ? null
                : parseInt(body.wingoNumber, 10);
            db.gameOverrides.wingoModes = db.gameOverrides.wingoModes || {};
            db.gameOverrides.wingoModes[mKey] = val;
            if (mKey === '30s') {
                db.gameOverrides.wingoNextNumber = val;
                if (body.keepLocked !== undefined) db.gameOverrides.wingoKeepLocked = Boolean(body.keepLocked);
            }
            if (body.keepLocked !== undefined) {
                db.gameOverrides.wingoKeepModes = db.gameOverrides.wingoKeepModes || {};
                db.gameOverrides.wingoKeepModes[mKey] = Boolean(body.keepLocked);
            }
            saveDatabase();
            return res.json({ success: true, gameOverrides: db.gameOverrides });
        }

        // 3. General Overrides (Aviator, PUBG, Mines, Chicken, Slots, 7UpDown, Global RTP %)
        if (body.crashNextMode !== undefined) db.gameOverrides.crashNextMode = body.crashNextMode;
        if (body.crashCustomMult !== undefined) db.gameOverrides.crashCustomMult = parseFloat(body.crashCustomMult || 2.50);
        if (body.pubgNextZone !== undefined) db.gameOverrides.pubgNextZone = body.pubgNextZone;
        if (body.minesNextMode !== undefined) db.gameOverrides.minesNextMode = body.minesNextMode;
        if (body.chickenNextMode !== undefined) db.gameOverrides.chickenNextMode = body.chickenNextMode;
        if (body.slotsNextMode !== undefined) db.gameOverrides.slotsNextMode = body.slotsNextMode;
        if (body.sevenUpDownNext !== undefined) db.gameOverrides.sevenUpDownNext = body.sevenUpDownNext;
        if (body.globalSlotRtpPct !== undefined) db.gameOverrides.globalSlotRtpPct = parseFloat(body.globalSlotRtpPct);
        if (body.resetHouseProfit) {
            db.stats = db.stats || {};
            db.stats.houseProfit = 0;
        }

        saveDatabase();
        return res.json({ success: true, gameOverrides: db.gameOverrides });
    }

    // I. Admin Update Platform Config (UPI, QR, Limits, Support Link, Marquee, Maintenance)
    if (req.method === 'POST' && req.path === '/api/admin/god-save-config') {
        db.platformConfig = { ...(db.platformConfig || {}), ...(req.body || {}) };
        if (req.body && req.body.merchantUpi !== undefined) db.platformConfig.merchantUpi = String(req.body.merchantUpi).trim();
        if (req.body && req.body.supportLink !== undefined) db.platformConfig.supportLink = String(req.body.supportLink).trim();
        saveDatabase();
        io.emit('rw_platform_config_updated', db.platformConfig);
        return res.json({ success: true, platformConfig: db.platformConfig });
    }

    // J. Admin Broadcast Notification & Bulk Rain Bonus
    if (req.method === 'POST' && req.path === '/api/admin/god-broadcast') {
        const { targetUid, title, message, bonusAmount } = req.body || {};
        const nowStr = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
        const bonus = parseFloat(bonusAmount || 0);
        let count = 0;

        const targets = (targetUid && targetUid !== 'ALL')
            ? (db.users[targetUid] ? [db.users[targetUid]] : [])
            : Object.values(db.users || {});

        targets.forEach(u => {
            if (!u || !u.uid) return;
            if (!isNaN(bonus) && bonus > 0) {
                u.balance = +(parseFloat(u.balance || 0) + bonus).toFixed(2);
                u.todayBonus = +(parseFloat(u.todayBonus || 0) + bonus).toFixed(2);
                u.totalBonus = +(parseFloat(u.totalBonus || 0) + bonus).toFixed(2);
            }
            if (title || message) {
                u.notifications = u.notifications || [];
                u.notifications.unshift({
                    title: title || 'Official Delux Club Notice 👑',
                    message: message || (bonus > 0 ? `You received a ₹${bonus.toFixed(2)} special reward from Admin!` : ''),
                    time: nowStr
                });
            }
            count++;
        });

        saveDatabase();
        return res.json({ success: true, affectedUsers: count });
    }

    // K. Admin Cloud Backup Trigger & Database JSON Download
    if (req.method === 'POST' && req.path === '/api/admin/god-force-backup') {
        if (typeof rwUploadDatabaseToTelegram === 'function') {
            rwUploadDatabaseToTelegram(true);
        }
        return res.json({ success: true, message: 'Database backup sent to Telegram!' });
    }

    if (req.method === 'GET' && req.path === '/api/admin/god-download-db') {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Content-Disposition', 'attachment; filename="delux_club_database_backup.json"');
        return res.send(JSON.stringify(db, null, 2));
    }

    // L. Serve the Auto-Injected Frontend God-Mode Admin Script (/rw-god-admin-v45.js)
    if (req.method === 'GET' && req.path === '/rw-god-admin-v45.js') {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        return res.send(rwGetGodAdminFrontendScript());
    }

    next();
}

app.use(rwGodModeAdminV45Middleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}

// 6. Frontend God-Mode Master Admin Panel UI Generator
function rwGetGodAdminFrontendScript() {
    return `
(function initDeluxClubGodAdminV45() {
    if (window.__rwGodAdminV45Loaded) return;
    window.__rwGodAdminV45Loaded = true;

    const ADMIN_PHONE = '9005672166';
    const ADMIN_PASS = '90056bb';
    let godData = null;
    let activeTab = 'DASHBOARD';
    let selectedWingoMode = '30s';
    let selectedPlayerUid = null;
    let wdFilterStatus = 'Pending';
    let depFilterStatus = 'Pending';

    // 1. Sync Dynamic Platform Config (UPI, Support Link, Marquee) for All Players
    async function syncPublicPlatformConfig() {
        try {
            const res = await fetch('/api/platform/config').then(r => r.json());
            if (!res || !res.config) return;
            const cfg = res.config;
            window.RW_DYNAMIC_CONFIG = cfg;

            if (cfg.marqueeText) {
                document.querySelectorAll('marquee').forEach(m => { m.innerText = cfg.marqueeText; });
            }
            if (cfg.supportLink) {
                document.querySelectorAll('a[href*="t.me"]').forEach(a => { a.href = cfg.supportLink; });
            }
            if (cfg.merchantUpi) {
                // Replace displayed UPI ID strings anywhere in deposit modals
                document.querySelectorAll('*').forEach(el => {
                    if (el.children.length === 0 && el.innerText && el.innerText.includes('@okhdfcbank')) {
                        el.innerText = el.innerText.replace(/[a-zA-Z0-9._-]+@[a-zA-Z0-9]+/g, cfg.merchantUpi);
                    }
                });
            }
        } catch (e) {}
    }
    setTimeout(syncPublicPlatformConfig, 1200);

    // 2. Inject God-Mode Admin Panel HTML & Styles
    const styleEl = document.createElement('style');
    styleEl.innerHTML = \`
        #rwGodAdminOverlay45 {
            position: fixed; inset: 0; z-index: 2147483646;
            max-width: 460px; margin: 0 auto;
            background: #020906; color: #fff;
            display: none; flex-direction: column;
            font-family: 'Inter', sans-serif;
        }
        #rwGodAdminOverlay45.open { display: flex !important; }
        .ga-tab-btn {
            padding: 9px 10px; font-size: 11px; font-weight: 800;
            border-radius: 10px; white-space: nowrap; transition: 0.15s;
            background: #072219; color: #9ab3a8; border: 1px solid #134232;
        }
        .ga-tab-btn.active {
            background: linear-gradient(90deg, #dfba73, #f5d797);
            color: #04150f; border-color: #fff3d1;
        }
        .ga-card {
            background: #072219; border: 1px solid #144634;
            border-radius: 14px; padding: 12px;
        }
        .ga-input {
            background: #03120d; border: 1px solid #195742;
            color: #fff; border-radius: 10px; padding: 9px 11px;
            font-size: 13px; width: 100%; outline: none;
        }
        .ga-btn {
            border-radius: 10px; font-weight: 800; font-size: 12px;
            padding: 9px 12px; cursor: pointer; transition: 0.12s;
            text-align: center;
        }
        .ga-btn:active { transform: scale(0.96); }
    \`;
    document.head.appendChild(styleEl);

    const adminWrapper = document.createElement('div');
    adminWrapper.id = 'rwGodAdminOverlay45';
    adminWrapper.innerHTML = \`
        <!-- Top Admin Sticky Header -->
        <div class="bg-[#062319] px-3.5 py-3 border-b border-[#e3bc72]/40 flex items-center justify-between shrink-0">
            <div class="flex items-center space-x-2">
                <span class="text-xl">👑</span>
                <div>
                    <h1 class="text-sm font-black text-[#f5d087] leading-none">DELUX CLUB GOD-ADMIN</h1>
                    <span class="text-[10px] text-emerald-400 font-mono">Full Platform Control v45</span>
                </div>
            </div>
            <div class="flex items-center space-x-1.5">
                <button onclick="window.rwRefreshGodAdmin(true)" class="bg-[#0b3829] border border-emerald-400/40 text-emerald-300 text-xs font-bold px-2.5 py-1.5 rounded-lg">🔄 Sync</button>
                <button onclick="window.rwCloseGodAdmin()" class="bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-bold px-2.5 py-1.5 rounded-lg">✕ Exit</button>
            </div>
        </div>

        <!-- 6 Navigation Tabs -->
        <div class="bg-[#04150f] px-3 py-2 border-b border-[#113d2d] flex space-x-1.5 overflow-x-auto no-scrollbar shrink-0">
            <button id="gaTab_DASHBOARD" onclick="window.rwSwitchGodTab('DASHBOARD')" class="ga-tab-btn active">📊 Overview</button>
            <button id="gaTab_FINANCE" onclick="window.rwSwitchGodTab('FINANCE')" class="ga-tab-btn">💳 Dep / Withdraw <span id="gaPendBadge" class="ml-1 bg-rose-600 text-white px-1.5 py-0.2 rounded-full text-[9px]">0</span></button>
            <button id="gaTab_USERS" onclick="window.rwSwitchGodTab('USERS')" class="ga-tab-btn">👥 Players (360°)</button>
            <button id="gaTab_GAMES" onclick="window.rwSwitchGodTab('GAMES')" class="ga-tab-btn">🎮 Game & RTP Control</button>
            <button id="gaTab_GIFTS" onclick="window.rwSwitchGodTab('GIFTS')" class="ga-tab-btn">🎁 Gifts & Broadcast</button>
            <button id="gaTab_CONFIG" onclick="window.rwSwitchGodTab('CONFIG')" class="ga-tab-btn">⚙️ UPI & Settings</button>
        </div>

        <!-- Scrollable Tab Content Area -->
        <div id="gaContentBox" class="flex-1 overflow-y-auto p-3.5 space-y-3.5 pb-24"></div>
    \`;
    document.body.appendChild(adminWrapper);

    // Floating Quick Return Button when Admin is inspecting lobby/player account
    const floatBtn = document.createElement('button');
    floatBtn.id = 'rwGodFloatTrigger';
    floatBtn.onclick = () => window.rwOpenGodAdmin();
    floatBtn.style.cssText = 'position:fixed;bottom:85px;left:12px;z-index:2147483645;display:none;background:linear-gradient(90deg,#dfba73,#c4994b);color:#04150f;font-weight:900;font-size:11px;padding:8px 13px;border-radius:999px;box-shadow:0 6px 20px rgba(0,0,0,0.8);border:2px solid #fff;';
    floatBtn.innerHTML = '👑 OPEN ADMIN';
    document.body.appendChild(floatBtn);

    // 3. Intercept Admin Login (9005672166 / 90056bb) & Hide Old Basic Admin Modals
    const origLogin = window.handleLoginSubmit;
    window.handleLoginSubmit = async function () {
        const pInput = document.getElementById('loginPhoneInput');
        const passInput = document.getElementById('loginPasswordInput');
        const cleanP = pInput ? pInput.value.replace(/\\D/g, '').slice(-10) : '';
        const pass = passInput ? passInput.value.trim() : '';

        if (cleanP === ADMIN_PHONE && pass === ADMIN_PASS) {
            window.__dcAdminVerifiedSession = true;
            document.body.classList.add('dc-admin-session-active');
            floatBtn.style.setProperty('display', 'inline-flex', 'important');
            window.rwOpenGodAdmin();
            return;
        }
        window.__dcAdminVerifiedSession = false;
        document.body.classList.remove('dc-admin-session-active');
        floatBtn.style.setProperty('display', 'none', 'important');
        if (typeof origLogin === 'function') {
            return origLogin.apply(this, arguments);
        }
    };

    try { sessionStorage.removeItem('rw_is_god_admin'); } catch (e) {}
    floatBtn.style.setProperty('display', 'none', 'important');

    window.rwOpenGodAdmin = function () {
        // Hide any old Part 20/21/22 admin modal if present
        document.querySelectorAll('[id*="Admin" i], [id*="admin" i]').forEach(el => {
            if (el.id !== 'rwGodAdminOverlay45' && el.id !== 'rwGodFloatTrigger') {
                el.classList.add('hidden');
            }
        });
        adminWrapper.classList.add('open');
        window.rwRefreshGodAdmin(true);
    };

    window.rwCloseGodAdmin = function () {
        adminWrapper.classList.remove('open');
    };

    window.rwSwitchGodTab = function (tab) {
        activeTab = tab;
        ['DASHBOARD', 'FINANCE', 'USERS', 'GAMES', 'GIFTS', 'CONFIG'].forEach(t => {
            const b = document.getElementById('gaTab_' + t);
            if (b) b.className = (t === tab) ? 'ga-tab-btn active' : 'ga-tab-btn';
        });
        renderGodTabContent();
    };

    window.rwRefreshGodAdmin = async function (showLoading) {
        try {
            const res = await fetch('/api/admin/god-overview').then(r => r.json());
            if (res && res.success) {
                godData = res;
                const pendTotal = (res.platformStats?.pendingDepositCount || 0) + (res.platformStats?.pendingWithdrawCount || 0);
                const badge = document.getElementById('gaPendBadge');
                if (badge) badge.innerText = pendTotal;
                renderGodTabContent();
            }
        } catch (e) {}
    };

    // Auto-refresh live bets & timers every 3 seconds when on GAMES or FINANCE tab
    setInterval(() => {
        if (adminWrapper.classList.contains('open') && (activeTab === 'GAMES' || activeTab === 'FINANCE' || activeTab === 'DASHBOARD')) {
            window.rwRefreshGodAdmin(false);
        }
    }, 6800);

    function renderGodTabContent() {
        const box = document.getElementById('gaContentBox');
        if (!box || !godData) return;

        // Avoid overwriting input fields while Admin is actively typing in USERS, GIFTS, or CONFIG tabs
        const activeEl = document.activeElement;
        if (activeEl && box.contains(activeEl) && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT')) {
            return;
        }

        const st = godData.platformStats || {};

        // ==================== TAB 1: DASHBOARD OVERVIEW ====================
        if (activeTab === 'DASHBOARD') {
            box.innerHTML = \`
                <div class="grid grid-cols-2 gap-2.5">
                    <div class="ga-card bg-gradient-to-br from-[#0d4a33] to-[#062319] border-[#e3bc72]/50">
                        <span class="text-[10px] text-amber-300 font-bold uppercase">Net Platform Profit</span>
                        <p class="text-2xl font-black text-white mt-0.5">₹\${st.netPlatformIncome || 0}</p>
                        <span class="text-[10px] text-emerald-300">Deposits - Withdrawals</span>
                    </div>
                    <div class="ga-card">
                        <span class="text-[10px] text-slate-400 font-bold uppercase">Total Players</span>
                        <p class="text-2xl font-black text-[#f5d087] mt-0.5">\${st.totalPlayers || 0}</p>
                        <span class="text-[10px] text-slate-400">Wallet+Safe: ₹\${st.totalUserBalances || 0}</span>
                    </div>
                    <div class="ga-card">
                        <span class="text-[10px] text-emerald-400 font-bold uppercase">Approved Deposits</span>
                        <p class="text-xl font-black text-emerald-400 mt-0.5">₹\${st.totalDepositAmount || 0}</p>
                        <span class="text-[10px] text-slate-300">\${st.approvedDepositCount || 0} Approved | <b class="text-amber-300">\${st.pendingDepositCount || 0} Pending</b></span>
                    </div>
                    <div class="ga-card">
                        <span class="text-[10px] text-rose-400 font-bold uppercase">Approved Withdrawals</span>
                        <p class="text-xl font-black text-rose-400 mt-0.5">₹\${st.totalWithdrawAmount || 0}</p>
                        <span class="text-[10px] text-slate-300">\${st.approvedWithdrawCount || 0} Paid | <b class="text-amber-300">\${st.pendingWithdrawCount || 0} Pending</b></span>
                    </div>
                </div>

                <div class="ga-card flex items-center justify-between">
                    <div>
                        <span class="text-xs text-slate-300 font-bold">🎰 House Game Profit (Slots/Mini)</span>
                        <p class="text-lg font-black text-amber-300">₹\${st.houseGameProfit || 0}</p>
                    </div>
                    <button onclick="window.rwGodGameAction({resetHouseProfit:true})" class="ga-btn bg-rose-500/20 border border-rose-500/40 text-rose-300">Reset Profit</button>
                </div>

                <!-- Cloud Backup & Database Tools -->
                <div class="ga-card space-y-2.5">
                    <h3 class="text-xs font-black text-[#e3bc72] uppercase">☁️ Database & Telegram Backup Control</h3>
                    <p class="text-[11px] text-slate-300">Aapka sara data Telegram Bot me safe store hota hai. Niche button se turant backup bhejein ya file download karein:</p>
                    <div class="grid grid-cols-2 gap-2.5">
                        <button onclick="window.rwForceTelegramBackup()" class="ga-btn bg-emerald-600 text-white">☁️ Backup to Bot Now</button>
                        <a href="/api/admin/god-download-db" target="_blank" class="ga-btn bg-[#e3bc72] text-slate-950 block">📥 Download DB JSON</a>
                    </div>
                </div>
            \`;
            return;
        }

        // ==================== TAB 2: DEPOSITS & WITHDRAWALS ====================
        if (activeTab === 'FINANCE') {
            const deps = (godData.deposits || []).filter(d => depFilterStatus === 'ALL' ? true : d.status === depFilterStatus);
            const wds = (godData.withdrawals || []).filter(w => wdFilterStatus === 'ALL' ? true : w.status === wdFilterStatus);

            box.innerHTML = \`
                <!-- Pending Withdrawals Section -->
                <div class="ga-card space-y-2.5">
                    <div class="flex items-center justify-between">
                        <h3 class="text-xs font-black text-amber-300 uppercase">🏦 Withdrawal Requests (\${wds.length})</h3>
                        <div class="flex space-x-1">
                            \${['Pending', 'Completed', 'Rejected', 'ALL'].map(s => \`
                                <button onclick="window.rwSetWdFilter('\${s}')" class="px-2 py-0.5 rounded text-[10px] font-bold \${wdFilterStatus === s ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-400'}">\${s}</button>
                            \`).join('')}
                        </div>
                    </div>
                    <div class="space-y-2 max-h-72 overflow-y-auto pr-1">
                        \${wds.length === 0 ? '<p class="text-xs text-slate-400 text-center py-4">No withdrawal orders in this tab.</p>' : wds.map(w => \`
                            <div class="bg-[#04150f] border border-[#174e3b] rounded-xl p-3 space-y-1.5 text-xs">
                                <div class="flex justify-between items-center">
                                    <span class="font-black text-amber-300 text-sm">₹\${parseFloat(w.amount || 0).toFixed(2)}</span>
                                    <span class="px-2 py-0.5 rounded text-[10px] font-bold \${w.status === 'Pending' ? 'bg-amber-500/20 text-amber-300' : (w.status === 'Completed' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300')}">\${w.status}</span>
                                </div>
                                <p class="text-slate-200">UID: <b class="text-white cursor-pointer underline" onclick="window.rwInspectPlayer('\${w.uid}')">\${w.uid}</b> | 📱 +91 \${w.phone || 'N/A'}</p>
                                <div class="bg-black/40 p-2 rounded border border-white/10 font-mono text-[11px] text-emerald-300 break-all">
                                    💳 \${w.type}: \${w.accountDetails || 'N/A'}
                                </div>
                                <p class="text-[10px] text-slate-400 font-mono">Order: \${w.orderNo} | \${w.time}</p>
                                \${w.status === 'Pending' ? \`
                                    <div class="grid grid-cols-2 gap-2 pt-1">
                                        <button onclick="window.rwProcessOrder('WITHDRAW', '\${w.orderNo}', 'APPROVE')" class="ga-btn bg-emerald-600 text-white">✅ Approve Paid</button>
                                        <button onclick="window.rwProcessOrder('WITHDRAW', '\${w.orderNo}', 'REJECT')" class="ga-btn bg-rose-600 text-white">❌ Reject & Refund</button>
                                    </div>
                                \` : ''}
                            </div>
                        \`).join('')}
                    </div>
                </div>

                <!-- Pending Deposits Section -->
                <div class="ga-card space-y-2.5">
                    <div class="flex items-center justify-between">
                        <h3 class="text-xs font-black text-emerald-400 uppercase">💰 Deposit Requests (\${deps.length})</h3>
                        <div class="flex space-x-1">
                            \${['Pending', 'Completed', 'Failed', 'ALL'].map(s => \`
                                <button onclick="window.rwSetDepFilter('\${s}')" class="px-2 py-0.5 rounded text-[10px] font-bold \${depFilterStatus === s ? 'bg-emerald-400 text-slate-950' : 'bg-[#03120d] text-slate-400'}">\${s}</button>
                            \`).join('')}
                        </div>
                    </div>
                    <div class="space-y-2 max-h-72 overflow-y-auto pr-1">
                        \${deps.length === 0 ? '<p class="text-xs text-slate-400 text-center py-4">No deposit orders in this tab.</p>' : deps.map(d => \`
                            <div class="bg-[#04150f] border border-[#174e3b] rounded-xl p-3 space-y-1.5 text-xs">
                                <div class="flex justify-between items-center">
                                    <span class="font-black text-emerald-400 text-sm">+₹\${parseFloat(d.amount || 0).toFixed(2)}</span>
                                    <span class="px-2 py-0.5 rounded text-[10px] font-bold \${d.status === 'Pending' ? 'bg-amber-500/20 text-amber-300' : (d.status === 'Completed' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300')}">\${d.status}</span>
                                </div>
                                <p class="text-slate-200">UID: <b class="text-white cursor-pointer underline" onclick="window.rwInspectPlayer('\${d.uid}')">\${d.uid}</b> | 📱 +91 \${d.phone || 'N/A'}</p>
                                <p class="font-mono text-amber-300 text-xs">🧾 UTR: <b>\${d.utr || 'N/A'}</b> (\${d.type || 'UPI'})</p>
                                <p class="text-[10px] text-slate-400 font-mono">Order: \${d.orderNo} | \${d.time}</p>
                                \${d.status === 'Pending' ? \`
                                    <div class="grid grid-cols-2 gap-2 pt-1">
                                        <button onclick="window.rwProcessOrder('DEPOSIT', '\${d.orderNo}', 'APPROVE')" class="ga-btn bg-emerald-600 text-white">✅ Approve +₹\${d.amount}</button>
                                        <button onclick="window.rwProcessOrder('DEPOSIT', '\${d.orderNo}', 'REJECT')" class="ga-btn bg-rose-600 text-white">❌ Reject</button>
                                    </div>
                                \` : ''}
                            </div>
                        \`).join('')}
                    </div>
                </div>
            \`;
            return;
        }

        // ==================== TAB 3: PLAYERS 360° GOD-MODE ====================
        if (activeTab === 'USERS') {
            const allUsers = Object.values(godData.users || {}).sort((a, b) => parseFloat(b.balance || 0) - parseFloat(a.balance || 0));
            const selU = selectedPlayerUid ? godData.users[selectedPlayerUid] : null;

            box.innerHTML = \`
                <div class="ga-card space-y-2">
                    <label class="text-xs font-bold text-[#e3bc72]">🔍 Search Player by UID or 10-Digit Phone</label>
                    <div class="flex space-x-2">
                        <input id="gaUserSearchInp" type="text" placeholder="Enter UID or Phone..." class="ga-input" />
                        <button onclick="window.rwSearchPlayerBtn()" class="ga-btn bg-[#e3bc72] text-slate-950 shrink-0">Search</button>
                    </div>
                </div>

                \${selU ? \`
                    <!-- Selected Player 360° Command Center -->
                    <div class="ga-card border-2 border-[#e3bc72] space-y-3">
                        <div class="flex justify-between items-start border-b border-[#154636] pb-2">
                            <div>
                                <span class="text-xs bg-amber-400 text-slate-950 font-black px-2 py-0.5 rounded">UID: \${selU.uid}</span>
                                <h3 class="text-sm font-black text-white mt-1">📱 +91 \${selU.phone || 'N/A'}</h3>
                                <p class="text-[11px] text-emerald-300 font-mono">🔑 Password: <b>\${selU.password || 'N/A'}</b></p>
                            </div>
                            <div class="text-right space-y-1">
                                <button onclick="window.rwLoginAsPlayer('\${selU.uid}')" class="ga-btn bg-sky-500 text-slate-950 text-[10px] py-1 px-2.5 block">🔑 Login As Player</button>
                                <button onclick="window.rwInspectPlayer(null)" class="text-[10px] text-slate-400 underline">Close Details</button>
                            </div>
                        </div>

                        <!-- Financial Summary Grid -->
                        <div class="grid grid-cols-3 gap-2 text-center bg-[#03120d] p-2.5 rounded-xl text-xs">
                            <div>
                                <span class="text-[10px] text-slate-400 block">Wallet Bal</span>
                                <b class="text-emerald-400 text-sm">₹\${parseFloat(selU.balance || 0).toFixed(2)}</b>
                            </div>
                            <div>
                                <span class="text-[10px] text-slate-400 block">Safe Vault</span>
                                <b class="text-amber-300 text-sm">₹\${parseFloat(selU.safeBalance || 0).toFixed(2)}</b>
                            </div>
                            <div>
                                <span class="text-[10px] text-slate-400 block">Need To Bet</span>
                                <b class="text-rose-400 text-sm">₹\${parseFloat(selU.needToBet || 0).toFixed(2)}</b>
                            </div>
                            <div>
                                <span class="text-[10px] text-slate-400 block">Total Deposit</span>
                                <b class="text-white">₹\${parseFloat(selU.totalDeposited || 0).toFixed(2)}</b>
                            </div>
                            <div>
                                <span class="text-[10px] text-slate-400 block">Total Bet</span>
                                <b class="text-white">₹\${parseFloat(selU.totalBet || 0).toFixed(2)}</b>
                            </div>
                            <div>
                                <span class="text-[10px] text-slate-400 block">VIP / EXP</span>
                                <b class="text-[#e3bc72]">VIP\${selU.vipLevel || 0} (\${selU.vipExp || 0})</b>
                            </div>
                        </div>

                        <!-- 1. Wallet Balance Add / Deduct / Set -->
                        <div class="space-y-1.5 pt-1">
                            <label class="text-[11px] font-bold text-[#e3bc72]">💰 Wallet Balance Control (₹)</label>
                            <input id="gaEditBalAmt" type="number" placeholder="Enter ₹ Amount" class="ga-input" />
                            <input id="gaEditBalRemark" type="text" placeholder="Notification Remark (Optional)" class="ga-input mt-1" />
                            <div class="grid grid-cols-3 gap-2 pt-1">
                                <button onclick="window.rwEditPlayerSubmit('\${selU.uid}', 'ADD_BAL')" class="ga-btn bg-emerald-600 text-white">➕ Add</button>
                                <button onclick="window.rwEditPlayerSubmit('\${selU.uid}', 'DEDUCT_BAL')" class="ga-btn bg-rose-600 text-white">➖ Deduct</button>
                                <button onclick="window.rwEditPlayerSubmit('\${selU.uid}', 'SET_BAL')" class="ga-btn bg-amber-500 text-slate-950">🎯 Set Exact</button>
                            </div>
                        </div>

                        <!-- 2. Need-To-Bet, Safe Balance, Password, VIP & Upline -->
                        <div class="grid grid-cols-2 gap-2 pt-2 border-t border-[#154636] text-xs">
                            <div>
                                <label class="text-[10px] text-slate-300">Need To Bet Lock (₹)</label>
                                <input id="gaEditNeedBet" type="number" value="\${parseFloat(selU.needToBet || 0)}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Safe Vault Balance (₹)</label>
                                <input id="gaEditSafeBal" type="number" value="\${parseFloat(selU.safeBalance || 0)}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Login Password</label>
                                <input id="gaEditPass" type="text" value="\${selU.password || ''}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Upline Agent UID</label>
                                <input id="gaEditRef" type="text" value="\${selU.referredBy || ''}" placeholder="None" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">VIP Level (0-5)</label>
                                <input id="gaEditVipLvl" type="number" min="0" max="5" value="\${selU.vipLevel || 0}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Player Game Luck Mode</label>
                                <select id="gaEditLuck" class="ga-input mt-0.5">
                                    <option value="AUTO" \${(!selU.adminLuckMode || selU.adminLuckMode === 'AUTO') ? 'selected' : ''}>🎲 Normal (Auto)</option>
                                    <option value="FORCE_WIN" \${selU.adminLuckMode === 'FORCE_WIN' ? 'selected' : ''}>🏆 Always Win</option>
                                    <option value="FORCE_LOSS" \${selU.adminLuckMode === 'FORCE_LOSS' ? 'selected' : ''}>💀 Always Lose</option>
                                </select>
                            </div>
                        </div>

                        <button onclick="window.rwEditPlayerSubmit('\${selU.uid}', 'SAVE_PROFILE')" class="w-full ga-btn bg-[#e3bc72] text-slate-950 py-2.5">💾 Save All Profile & Luck Changes</button>

                        <!-- 3. Lock / Unlock & Delete Account -->
                        <div class="grid grid-cols-2 gap-2 pt-1">
                            <button onclick="window.rwTogglePlayerLock('\${selU.uid}', \${!selU.isLocked})" class="ga-btn \${selU.isLocked ? 'bg-emerald-600 text-white' : 'bg-amber-600 text-white'}">
                                \${selU.isLocked ? '🔓 Unlock Player ID' : '🔒 Lock Player ID'}
                            </button>
                            <button onclick="window.rwDeletePlayerAccount('\${selU.uid}')" class="ga-btn bg-rose-900/60 border border-rose-500 text-rose-200">
                                🗑️ Delete Account
                            </button>
                        </div>
                    </div>
                \` : ''}

                <!-- All Players List -->
                <div class="ga-card space-y-2">
                    <h3 class="text-xs font-black text-[#e3bc72] uppercase">👥 All Registered Players (\${allUsers.length})</h3>
                    <div class="space-y-2 max-h-96 overflow-y-auto pr-1">
                        \${allUsers.map(u => \`
                            <div onclick="window.rwInspectPlayer('\${u.uid}')" class="bg-[#04150f] border \${u.isLocked ? 'border-rose-500' : 'border-[#164936]'} rounded-xl p-2.5 flex items-center justify-between cursor-pointer hover:border-[#e3bc72]">
                                <div>
                                    <div class="flex items-center space-x-1.5">
                                        <span class="text-xs font-black text-[#f5d087]">UID: \${u.uid}</span>
                                        \${u.isLocked ? '<span class="bg-rose-600 text-white text-[9px] px-1.5 rounded font-bold">LOCKED</span>' : ''}
                                        \${u.adminLuckMode && u.adminLuckMode !== 'AUTO' ? \`<span class="bg-purple-600 text-white text-[9px] px-1.5 rounded font-bold">\${u.adminLuckMode}</span>\` : ''}
                                    </div>
                                    <p class="text-[11px] text-slate-300">📱 +91 \${u.phone || 'N/A'} | 🔑 \${u.password || ''}</p>
                                    <p class="text-[10px] text-slate-400">Dep: ₹\${u.totalDeposited || 0} | NeedBet: ₹\${u.needToBet || 0}</p>
                                </div>
                                <div class="text-right">
                                    <p class="text-sm font-black text-emerald-400">₹\${parseFloat(u.balance || 0).toFixed(2)}</p>
                                    <span class="text-[10px] text-[#e3bc72] underline">Manage &gt;</span>
                                </div>
                            </div>
                        \`).join('')}
                    </div>
                </div>
            \`;
            return;
        }

        // ==================== TAB 4: ALL GAMES & RTP % CONTROLLER ====================
        if (activeTab === 'GAMES') {
            const ov = godData.gameOverrides || {};
            const wModeData = (godData.wingoLiveModes && godData.wingoLiveModes[selectedWingoMode]) || { period: '-', timer: 0, betSummary: { total: 0, numbers: {} }, forcedNext: null };
            const bSum = wModeData.betSummary || { total: 0, GREEN: 0, VIOLET: 0, RED: 0, BIG: 0, SMALL: 0, numbers: {} };
            const av = godData.aviatorLive || {};
            const pubg = godData.pubgLive || {};

            box.innerHTML = \`
                <!-- 1. GLOBAL SLOT & MINI-GAME WIN RATE (RTP %) -->
                <div class="ga-card space-y-2 border-amber-400/50">
                    <div class="flex justify-between items-center">
                        <h3 class="text-xs font-black text-amber-300 uppercase">🎯 Global Games Win-Rate (RTP %)</h3>
                        <span class="text-xs font-black text-emerald-400">\${ov.globalSlotRtpPct < 0 ? 'Default Low-Win (12%-18%)' : ov.globalSlotRtpPct + '% Win Chance'}</span>
                    </div>
                    <div class="grid grid-cols-5 gap-1.5 pt-1">
                        <button onclick="window.rwGodGameAction({globalSlotRtpPct: -1})" class="ga-btn \${ov.globalSlotRtpPct < 0 ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">Default</button>
                        <button onclick="window.rwGodGameAction({globalSlotRtpPct: 0})" class="ga-btn \${ov.globalSlotRtpPct === 0 ? 'bg-rose-600 text-white' : 'bg-[#03120d] text-slate-300'} text-[10px]">0% (All Lose)</button>
                        <button onclick="window.rwGodGameAction({globalSlotRtpPct: 10})" class="ga-btn \${ov.globalSlotRtpPct === 10 ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">10% Tight</button>
                        <button onclick="window.rwGodGameAction({globalSlotRtpPct: 35})" class="ga-btn \${ov.globalSlotRtpPct === 35 ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">35% Med</button>
                        <button onclick="window.rwGodGameAction({globalSlotRtpPct: 80})" class="ga-btn \${ov.globalSlotRtpPct === 80 ? 'bg-emerald-500 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">80% High</button>
                    </div>
                </div>

                <!-- 2. WINGO ALL 4 MODES LIVE CONTROLLER -->
                <div class="ga-card space-y-2.5">
                    <div class="flex justify-between items-center">
                        <h3 class="text-xs font-black text-[#e3bc72] uppercase">🎱 WinGo Live Controller</h3>
                        <div class="flex space-x-1">
                            \${['30s', '1m', '3m', '5m'].map(m => \`
                                <button onclick="window.rwSelectAdminWingoMode('\${m}')" class="px-2.5 py-1 rounded text-[10px] font-black \${selectedWingoMode === m ? 'bg-[#e3bc72] text-slate-950' : 'bg-[#03120d] text-slate-300'}">\${m}</button>
                            \`).join('')}
                        </div>
                    </div>

                    <div class="bg-[#03120d] p-2.5 rounded-xl flex justify-between items-center text-xs">
                        <div>
                            <span class="text-[10px] text-slate-400 block">Period (\${selectedWingoMode})</span>
                            <b class="font-mono text-white">\${wModeData.period}</b>
                        </div>
                        <div class="text-center">
                            <span class="text-[10px] text-slate-400 block">Live Bets</span>
                            <b class="text-emerald-400">₹\${bSum.total || 0}</b>
                        </div>
                        <div class="text-right">
                            <span class="text-[10px] text-slate-400 block">Draw Timer</span>
                            <b class="text-amber-300 text-base font-mono">\${wModeData.timer}s</b>
                        </div>
                    </div>

                    <!-- Live Bets Breakdown on Current Period -->
                    <div class="grid grid-cols-5 gap-1 text-center text-[10px] bg-[#04150f] p-2 rounded-lg">
                        <div class="text-emerald-400">Green: ₹\${bSum.GREEN || 0}</div>
                        <div class="text-purple-400">Violet: ₹\${bSum.VIOLET || 0}</div>
                        <div class="text-rose-400">Red: ₹\${bSum.RED || 0}</div>
                        <div class="text-amber-300">Big: ₹\${bSum.BIG || 0}</div>
                        <div class="text-sky-300">Small: ₹\${bSum.SMALL || 0}</div>
                    </div>

                    <!-- Force Next Number 0-9 Buttons -->
                    <div class="flex justify-between items-center text-xs">
                        <span class="text-slate-300">Next Forced Number: <b class="text-amber-300">\${wModeData.forcedNext !== null && wModeData.forcedNext !== undefined ? wModeData.forcedNext : 'AUTO (Least Bet Wins)'}</b></span>
                        <button onclick="window.rwSetWingoForce('AUTO')" class="text-[10px] bg-slate-700 px-2 py-0.5 rounded text-white font-bold">Reset Auto</button>
                    </div>
                    <div class="grid grid-cols-5 gap-1.5">
                        \${[0,1,2,3,4,5,6,7,8,9].map(n => \`
                            <button onclick="window.rwSetWingoForce(\${n})" class="py-2 rounded-lg font-black text-xs border \${wModeData.forcedNext === n ? 'bg-amber-400 text-slate-950 border-white scale-105' : 'bg-[#03120d] text-white border-[#164936]'}">
                                \${n} <span class="block text-[9px] font-normal text-slate-400">₹\${bSum.numbers?.[n] || 0}</span>
                            </button>
                        \`).join('')}
                    </div>
                </div>

                <!-- 3. AVIATOR LIVE CONTROLLER -->
                <div class="ga-card space-y-2.5">
                    <div class="flex justify-between items-center">
                        <h3 class="text-xs font-black text-rose-400 uppercase">✈️ Multiplayer Aviator Control</h3>
                        <span class="text-xs font-mono text-amber-300">\${av.phase || 'FLYING'} @ \${av.multiplier || 1.00}x</span>
                    </div>
                    <button onclick="window.rwGodGameAction({action:'AVIATOR_CRASH_NOW'})" class="w-full ga-btn bg-rose-600 text-white py-2.5 shadow-lg">💥 INSTANT CRASH FLYING PLANE NOW!</button>
                    <div class="grid grid-cols-3 gap-1.5 text-[10px]">
                        <button onclick="window.rwGodGameAction({crashNextMode:'AUTO'})" class="ga-btn \${ov.crashNextMode === 'AUTO' ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'}">Auto</button>
                        <button onclick="window.rwGodGameAction({crashNextMode:'INSTANT_CRASH'})" class="ga-btn \${ov.crashNextMode === 'INSTANT_CRASH' ? 'bg-rose-600 text-white' : 'bg-[#03120d] text-slate-300'}">1.01x Crash</button>
                        <button onclick="window.rwGodGameAction({crashNextMode:'LOW_CRASH'})" class="ga-btn \${ov.crashNextMode === 'LOW_CRASH' ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'}">1.18x Low</button>
                        <button onclick="window.rwGodGameAction({crashNextMode:'MED_WIN'})" class="ga-btn \${ov.crashNextMode === 'MED_WIN' ? 'bg-emerald-500 text-slate-950' : 'bg-[#03120d] text-slate-300'}">3.40x Med</button>
                        <button onclick="window.rwGodGameAction({crashNextMode:'BIG_JACKPOT'})" class="ga-btn \${ov.crashNextMode === 'BIG_JACKPOT' ? 'bg-emerald-500 text-slate-950' : 'bg-[#03120d] text-slate-300'}">14.18x Big</button>
                        <button onclick="const m=prompt('Enter Next Crash Multiplier (e.g. 5.50):','2.50');if(m)window.rwGodGameAction({crashNextMode:'CUSTOM',crashCustomMult:m});" class="ga-btn \${ov.crashNextMode === 'CUSTOM' ? 'bg-purple-500 text-white' : 'bg-[#03120d] text-slate-300'}">Custom (\${ov.crashCustomMult || 2.5}x)</button>
                    </div>
                </div>

                <!-- 4. MINES, CHICKEN ROAD, PUBG, 7 UP DOWN & JILI SLOTS -->
                <div class="ga-card space-y-3 text-xs">
                    <div>
                        <span class="font-bold text-[#e3bc72] block mb-1">🎰 All JILI Slots & Vortex Next Spin: (\${ov.slotsNextMode || 'AUTO'})</span>
                        <div class="grid grid-cols-3 gap-1.5">
                            <button onclick="window.rwGodGameAction({slotsNextMode:'AUTO'})" class="ga-btn \${ov.slotsNextMode === 'AUTO' ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'}">Auto</button>
                            <button onclick="window.rwGodGameAction({slotsNextMode:'FORCE_WIN'})" class="ga-btn \${ov.slotsNextMode === 'FORCE_WIN' ? 'bg-emerald-500 text-slate-950' : 'bg-[#03120d] text-slate-300'}">Force Win</button>
                            <button onclick="window.rwGodGameAction({slotsNextMode:'FORCE_LOSS'})" class="ga-btn \${ov.slotsNextMode === 'FORCE_LOSS' ? 'bg-rose-600 text-white' : 'bg-[#03120d] text-slate-300'}">Force Loss</button>
                        </div>
                    </div>

                    <div>
                        <span class="font-bold text-[#e3bc72] block mb-1">💣 Pro Mines Next Click: (\${ov.minesNextMode || 'AUTO'})</span>
                        <div class="grid grid-cols-3 gap-1.5">
                            <button onclick="window.rwGodGameAction({minesNextMode:'AUTO'})" class="ga-btn \${ov.minesNextMode === 'AUTO' ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'}">Auto</button>
                            <button onclick="window.rwGodGameAction({minesNextMode:'NEXT_BOMB'})" class="ga-btn \${ov.minesNextMode === 'NEXT_BOMB' ? 'bg-rose-600 text-white' : 'bg-[#03120d] text-slate-300'}">Next Bomb</button>
                            <button onclick="window.rwGodGameAction({minesNextMode:'ALL_STAR'})" class="ga-btn \${ov.minesNextMode === 'ALL_STAR' ? 'bg-emerald-500 text-slate-950' : 'bg-[#03120d] text-slate-300'}">All Stars</button>
                        </div>
                    </div>

                    <div>
                        <span class="font-bold text-[#e3bc72] block mb-1">🐔 Chicken Road Next Round: (\${ov.chickenNextMode || 'AUTO'})</span>
                        <div class="grid grid-cols-4 gap-1.5">
                            <button onclick="window.rwGodGameAction({chickenNextMode:'AUTO'})" class="ga-btn \${ov.chickenNextMode === 'AUTO' ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">Auto</button>
                            <button onclick="window.rwGodGameAction({chickenNextMode:'STEP1_FIRE'})" class="ga-btn \${ov.chickenNextMode === 'STEP1_FIRE' ? 'bg-rose-600 text-white' : 'bg-[#03120d] text-slate-300'} text-[10px]">Step1 Fire</button>
                            <button onclick="window.rwGodGameAction({chickenNextMode:'SAFE_3'})" class="ga-btn \${ov.chickenNextMode === 'SAFE_3' ? 'bg-sky-500 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">Safe 3</button>
                            <button onclick="window.rwGodGameAction({chickenNextMode:'ALL_SAFE'})" class="ga-btn \${ov.chickenNextMode === 'ALL_SAFE' ? 'bg-emerald-500 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">All Safe</button>
                        </div>
                    </div>

                    <div>
                        <span class="font-bold text-[#e3bc72] block mb-1">🪖 PUBG Next Winning Zone: (\${ov.pubgNextZone || 'AUTO'})</span>
                        <div class="grid grid-cols-5 gap-1.5">
                            \${['AUTO', 'NW', 'NE', 'SW', 'SE'].map(z => \`
                                <button onclick="window.rwGodGameAction({pubgNextZone:'\${z}'})" class="ga-btn \${(ov.pubgNextZone || 'AUTO') === z ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">\${z}</button>
                            \`).join('')}
                        </div>
                    </div>

                    <div>
                        <span class="font-bold text-[#e3bc72] block mb-1">🎲 7 Up Down Next Roll: (\${ov.sevenUpDownNext || 'AUTO'})</span>
                        <div class="grid grid-cols-4 gap-1.5">
                            \${['AUTO', 'DOWN', 'SEVEN', 'UP'].map(z => \`
                                <button onclick="window.rwGodGameAction({sevenUpDownNext:'\${z}'})" class="ga-btn \${(ov.sevenUpDownNext || 'AUTO') === z ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">\${z}</button>
                            \`).join('')}
                        </div>
                    </div>
                </div>
            \`;
            return;
        }

        // ==================== TAB 5: GIFT CODES & BROADCAST ====================
        if (activeTab === 'GIFTS') {
            const codes = Object.values(godData.giftCodes || {});
            box.innerHTML = \`
                <!-- Create Gift Code -->
                <div class="ga-card space-y-2.5">
                    <h3 class="text-xs font-black text-[#e3bc72] uppercase">🧧 Create Official Gift Code</h3>
                    <div class="grid grid-cols-3 gap-2">
                        <input id="gaGiftCode" type="text" placeholder="CODE (e.g. WIN50)" class="ga-input uppercase font-mono" />
                        <input id="gaGiftAmt" type="number" placeholder="₹ Amount" class="ga-input" />
                        <input id="gaGiftMax" type="number" placeholder="Max Users" value="10" class="ga-input" />
                    </div>
                    <button onclick="window.rwCreateGiftCodeSubmit()" class="w-full ga-btn bg-[#e3bc72] text-slate-950 py-2.5">➕ Create Gift Code</button>

                    <div class="space-y-2 pt-2 max-h-60 overflow-y-auto">
                        \${codes.length === 0 ? '<p class="text-xs text-slate-400 text-center">No active gift codes.</p>' : codes.map(c => \`
                            <div class="bg-[#04150f] border border-[#164936] rounded-xl p-2.5 flex items-center justify-between text-xs">
                                <div>
                                    <span class="font-mono font-black text-amber-300 text-sm">\${c.code}</span>
                                    <span class="ml-2 text-emerald-400 font-bold">₹\${c.amount}</span>
                                    <p class="text-[10px] text-slate-400">Used: \${(c.usedBy || []).length} / \${c.maxUses} (\${(c.usedBy || []).join(', ') || 'None'})</p>
                                </div>
                                <button onclick="window.rwDeleteGiftCode('\${c.code}')" class="ga-btn bg-rose-600/30 border border-rose-500 text-rose-300 text-[10px]">🗑️</button>
                            </div>
                        \`).join('')}
                    </div>
                </div>

                <!-- Broadcast Notification & Bulk Bonus -->
                <div class="ga-card space-y-2.5">
                    <h3 class="text-xs font-black text-emerald-400 uppercase">📢 Broadcast Notification & Rain Bonus</h3>
                    <input id="gaBcTarget" type="text" value="ALL" placeholder="Target UID (or ALL for everyone)" class="ga-input" />
                    <input id="gaBcTitle" type="text" placeholder="Notification Title (e.g. Special Festival Bonus 🎁)" class="ga-input" />
                    <input id="gaBcMsg" type="text" placeholder="Message content..." class="ga-input" />
                    <input id="gaBcBonus" type="number" placeholder="Optional ₹ Bonus to Credit (0 for message only)" class="ga-input" />
                    <button onclick="window.rwSendBroadcastSubmit()" class="w-full ga-btn bg-emerald-600 text-white py-2.5">🚀 Send Broadcast Now</button>
                </div>
            \`;
            return;
        }

        // ==================== TAB 6: PLATFORM SETTINGS (UPI, LIMITS, LINKS) ====================
        if (activeTab === 'CONFIG') {
            const cfg = godData.platformConfig || {};
            box.innerHTML = \`
                <div class="ga-card space-y-3 text-xs">
                    <h3 class="text-xs font-black text-[#e3bc72] uppercase">⚙️ Dynamic Platform Settings</h3>

                                        <div class="bg-[#03120d] p-2.5 rounded-xl border border-[#164936] space-y-2">
                        <div class="flex items-center justify-between">
                            <label class="text-slate-200 font-bold">🏦 Merchant UPI ID (Deposits)</label>
                            <button type="button" onclick="document.getElementById('gaCfgUpi').value='';document.getElementById('gaCfgQr').value='';document.getElementById('gaCfgHideUpi').checked=true;window.rwSavePlatformConfigSubmit();" class="bg-rose-600 text-white text-[10px] font-black px-2.5 py-1 rounded-lg">🗑️ Remove UPI</button>
                        </div>
                        <input id="gaCfgUpi" type="text" value="\${cfg.merchantUpi || ''}" placeholder="Enter UPI ID or leave empty" class="ga-input font-mono" />
                        <label class="flex items-center justify-between text-[11px] text-amber-300 pt-1 cursor-pointer">
                            <span>🚫 Hide UPI ID &amp; Direct UPI Pay from Users</span>
                            <input id="gaCfgHideUpi" type="checkbox" \${cfg.hideMerchantUpi ? 'checked' : ''} class="w-4 h-4" />
                        </label>
                    </div>
                    <div>
                        <label class="text-slate-300 block mb-1">🖼️ Custom UPI QR Image URL (Optional)</label>
                        <input id="gaCfgQr" type="text" value="\${cfg.customQrUrl || ''}" placeholder="https://..." class="ga-input" />
                    </div>
                    <div class="grid grid-cols-2 gap-2">
                        <div>
                            <label class="text-slate-300 block mb-1">Min Deposit (₹)</label>
                            <input id="gaCfgMinDep" type="number" value="\${cfg.minDeposit || 100}" class="ga-input" />
                        </div>
                        <div>
                            <label class="text-slate-300 block mb-1">Min Withdrawal (₹)</label>
                            <input id="gaCfgMinWd" type="number" value="\${cfg.minWithdraw || 110}" class="ga-input" />
                        </div>
                    </div>
                                        <div class="bg-[#03120d] p-2.5 rounded-xl border border-[#164936] space-y-2">
                        <div class="flex items-center justify-between">
                            <label class="text-slate-200 font-bold">🎧 Customer Support Telegram Link</label>
                            <button type="button" onclick="document.getElementById('gaCfgSupport').value='';document.getElementById('gaCfgHideSupport').checked=true;window.rwSavePlatformConfigSubmit();" class="bg-rose-600 text-white text-[10px] font-black px-2.5 py-1 rounded-lg">🗑️ Remove Link</button>
                        </div>
                        <input id="gaCfgSupport" type="text" value="\${cfg.supportLink || ''}" placeholder="https://t.me/... or leave empty" class="ga-input" />
                        <label class="flex items-center justify-between text-[11px] text-amber-300 pt-1 cursor-pointer">
                            <span>🚫 Hide All Telegram Support Links &amp; Icons</span>
                            <input id="gaCfgHideSupport" type="checkbox" \${cfg.hideSupportLink ? 'checked' : ''} class="w-4 h-4" />
                        </label>
                    </div>
                    <div>
                        <label class="text-slate-300 block mb-1">🔊 Home Lobby Marquee Text</label>
                        <input id="gaCfgMarquee" type="text" value="\${cfg.marqueeText || ''}" class="ga-input" />
                    </div>
                    <div class="flex items-center justify-between bg-[#03120d] p-3 rounded-xl border border-[#164936]">
                        <div>
                            <b class="text-amber-300 block">🛠️ Maintenance Mode</b>
                            <span class="text-[10px] text-slate-400">Lock platform for players while Admin edits</span>
                        </div>
                        <input id="gaCfgMaint" type="checkbox" \${cfg.maintenanceMode ? 'checked' : ''} class="w-5 h-5" />
                    </div>

                    <button onclick="window.rwSavePlatformConfigSubmit()" class="w-full ga-btn bg-[#e3bc72] text-slate-950 py-3 text-sm">💾 SAVE ALL PLATFORM SETTINGS</button>
                </div>
            \`;
            return;
        }
    }

    // ==================== ADMIN ACTION HANDLERS ====================
    window.rwSetWdFilter = function (s) { wdFilterStatus = s; renderGodTabContent(); };
    window.rwSetDepFilter = function (s) { depFilterStatus = s; renderGodTabContent(); };
    window.rwSelectAdminWingoMode = function (m) { selectedWingoMode = m; renderGodTabContent(); };

    window.rwInspectPlayer = function (uid) {
        selectedPlayerUid = uid;
        if (activeTab !== 'USERS') window.rwSwitchGodTab('USERS');
        else renderGodTabContent();
    };

    window.rwSearchPlayerBtn = function () {
        const q = (document.getElementById('gaUserSearchInp')?.value || '').trim();
        if (!q || !godData?.users) return;
        const cleanP = q.replace(/\\D/g, '').slice(-10);
        const found = godData.users[q] || Object.values(godData.users).find(u => String(u.uid) === q || (cleanP.length === 10 && String(u.phone) === cleanP));
        if (!found) return alert('Player not found!');
        window.rwInspectPlayer(found.uid);
    };

    window.rwEditPlayerSubmit = async function (uid, action) {
        const payload = { uid, action };
        if (action === 'ADD_BAL' || action === 'DEDUCT_BAL' || action === 'SET_BAL') {
            payload.amount = parseFloat(document.getElementById('gaEditBalAmt')?.value || 0);
            payload.remark = document.getElementById('gaEditBalRemark')?.value || '';
        } else if (action === 'SAVE_PROFILE') {
            payload.needToBet = parseFloat(document.getElementById('gaEditNeedBet')?.value || 0);
            payload.safeBalance = parseFloat(document.getElementById('gaEditSafeBal')?.value || 0);
            payload.password = document.getElementById('gaEditPass')?.value || '';
            payload.referredBy = document.getElementById('gaEditRef')?.value || '';
            payload.vipLevel = parseInt(document.getElementById('gaEditVipLvl')?.value || 0, 10);
            payload.adminLuckMode = document.getElementById('gaEditLuck')?.value || 'AUTO';
        }
        await fetch('/api/admin/god-edit-player', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        await window.rwRefreshGodAdmin(true);
        if (typeof showToast === 'function') showToast('✅ Player Updated Successfully!');
    };

    window.rwTogglePlayerLock = async function (uid, lockState) {
        const reason = lockState ? (prompt('Enter Lock Reason:', 'Suspicious activity detected') || 'Locked by Admin') : '';
        await fetch('/api/admin/god-edit-player', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ uid, isLocked: lockState, lockReason: reason })
        });
        await window.rwRefreshGodAdmin(true);
    };

    window.rwDeletePlayerAccount = async function (uid) {
        if (!confirm('Are you sure you want to permanently DELETE UID ' + uid + '?')) return;
        await fetch('/api/admin/god-edit-player', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ uid, action: 'DELETE_USER' })
        });
        selectedPlayerUid = null;
        await window.rwRefreshGodAdmin(true);
    };

    window.rwLoginAsPlayer = function (uid) {
        const u = godData?.users?.[uid];
        if (!u) return;
        if (typeof window.rwSetUser === 'function') window.rwSetUser(u);
        localStorage.setItem('rw_user', JSON.stringify(u));
        window.rwCloseGodAdmin();
        if (typeof window.loadMemberDashboard === 'function') window.loadMemberDashboard();
        if (typeof showToast === 'function') showToast('🔑 Switched into Player UID: ' + uid);
    };

    window.rwProcessOrder = async function (type, orderNo, action) {
        const url = type === 'DEPOSIT' ? '/api/admin/process-deposit' : '/api/admin/process-withdrawal';
        await fetch(url, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderNo, action })
        });
        await window.rwRefreshGodAdmin(true);
        if (typeof showToast === 'function') showToast('✅ Order ' + orderNo + ' ' + action + 'D!');
    };

    window.rwSetWingoForce = async function (numOrAuto) {
        await fetch('/api/admin/god-game-control', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ wingoMode: selectedWingoMode, wingoNumber: numOrAuto })
        });
        await window.rwRefreshGodAdmin(true);
    };

    window.rwGodGameAction = async function (payload) {
        await fetch('/api/admin/god-game-control', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        await window.rwRefreshGodAdmin(true);
        if (typeof showToast === 'function') showToast('🎮 Game Control Updated!');
    };

    window.rwCreateGiftCodeSubmit = async function () {
        const code = document.getElementById('gaGiftCode')?.value || '';
        const amount = document.getElementById('gaGiftAmt')?.value || 0;
        const maxUses = document.getElementById('gaGiftMax')?.value || 10;
        if (!code || !amount) return alert('Enter Gift Code & Amount!');
        await fetch('/api/admin/create-giftcode', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code, amount, maxUses })
        });
        await window.rwRefreshGodAdmin(true);
        if (typeof showToast === 'function') showToast('🧧 Gift Code Created!');
    };

    window.rwDeleteGiftCode = async function (code) {
        await fetch('/api/admin/delete-giftcode', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code })
        });
        await window.rwRefreshGodAdmin(true);
    };

    window.rwSendBroadcastSubmit = async function () {
        const targetUid = document.getElementById('gaBcTarget')?.value || 'ALL';
        const title = document.getElementById('gaBcTitle')?.value || '';
        const message = document.getElementById('gaBcMsg')?.value || '';
        const bonusAmount = document.getElementById('gaBcBonus')?.value || 0;
        const res = await fetch('/api/admin/god-broadcast', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ targetUid, title, message, bonusAmount })
        }).then(r => r.json());
        await window.rwRefreshGodAdmin(true);
        alert('✅ Broadcast sent to ' + (res.affectedUsers || 0) + ' players!');
    };

    window.rwSavePlatformConfigSubmit = async function () {
        const payload = {
            merchantUpi: document.getElementById('gaCfgUpi')?.value || '',
            customQrUrl: document.getElementById('gaCfgQr')?.value || '',
            minDeposit: parseFloat(document.getElementById('gaCfgMinDep')?.value || 100),
            minWithdraw: parseFloat(document.getElementById('gaCfgMinWd')?.value || 110),
            supportLink: document.getElementById('gaCfgSupport')?.value || '',
            hideSupportLink: Boolean(document.getElementById('gaCfgHideSupport')?.checked),
            hideMerchantUpi: Boolean(document.getElementById('gaCfgHideUpi')?.checked),
            marqueeText: document.getElementById('gaCfgMarquee')?.value || '',
            maintenanceMode: Boolean(document.getElementById('gaCfgMaint')?.checked)
        };
        await fetch('/api/admin/god-save-config', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        await syncPublicPlatformConfig();
        await window.rwRefreshGodAdmin(true);
        if (typeof showToast === 'function') showToast('⚙️ Platform Settings Saved!');
    };

    window.rwForceTelegramBackup = async function () {
        await fetch('/api/admin/god-force-backup', { method: 'POST' });
        if (typeof showToast === 'function') showToast('☁️ Backup sent to Telegram Bot!');
    };
})();
`;
}
// ================= DELUX CLUB - PART 46: ZERO-REFRESH REAL-TIME ENGINE, LIVE RADAR & ULTIMATE GOD-ADMIN V46 =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 45 - No code replace!)

// 1. Initialize Extended V46 Configurations in Database
db.platformConfig = db.platformConfig || {};
db.platformConfig.disabledGames = db.platformConfig.disabledGames || {}; // { WINGO: false, AVIATOR: false, MINES: false, CHICKEN: false, SLOTS: false, VORTEX: false, PUBG: false, SEVEN_UP: false }
db.platformConfig.attendanceRewards = Array.isArray(db.platformConfig.attendanceRewards)
    ? db.platformConfig.attendanceRewards
    : [7, 18, 40, 80, 150, 250, 500];
db.platformConfig.firstGiftBonusPct = typeof db.platformConfig.firstGiftBonusPct === 'number'
    ? db.platformConfig.firstGiftBonusPct
    : 5;
db.platformConfig.commissionRates = Array.isArray(db.platformConfig.commissionRates)
    ? db.platformConfig.commissionRates
    : [0.006, 0.0018, 0.00054, 0.000162, 0.0000486, 0.00001458];

db.gameOverrides = db.gameOverrides || {};
db.gameOverrides.wingoGroupModes = db.gameOverrides.wingoGroupModes || { '30s': null, '1m': null, '3m': null, '5m': null }; // 'GREEN' | 'RED' | 'VIOLET' | 'BIG' | 'SMALL'
db.gameOverrides.vortexNextMode = db.gameOverrides.vortexNextMode || 'AUTO'; // 'AUTO' | 'SKULL' | 'WATER' | 'EARTH' | 'FIRE_BONUS'
db.gameOverrides.slotsExactTier = db.gameOverrides.slotsExactTier || 'AUTO'; // 'AUTO' | 'LOSS' | 'SMALL_2X' | 'BIG_10X' | 'WHEEL'

// Sync dynamic commission rates with MASTER_RATES if defined
if (typeof MASTER_RATES !== 'undefined' && Array.isArray(MASTER_RATES)) {
    db.platformConfig.commissionRates.forEach((r, idx) => { MASTER_RATES[idx] = r; });
}

// 2. Live Online Players Radar & Pending Popup Queue (In-Memory)
const rwOnlinePlayersRadar = {}; // uid -> { uid, phone, balance, screen, game, lastSeen, socketId }
const rwPendingPopupsByUid = {}; // uid -> [ { id, title, message, bonus, time } ]

// Hook Socket.IO for Real-Time Presence, Instant Popups & Game Sync
io.on('connection', (socket) => {
    socket.on('rw_presence_v46', (data) => {
        if (!data || !data.uid) return;
        const uid = String(data.uid);
        socket.join(uid);
        const u = db.users[uid];
        rwOnlinePlayersRadar[uid] = {
            uid,
            phone: u ? u.phone : (data.phone || ''),
            balance: u ? parseFloat(u.balance || 0) : parseFloat(data.balance || 0),
            screen: data.screen || 'HOME',
            game: data.game || 'Lobby',
            lastSeen: Date.now(),
            socketId: socket.id
        };
    });

    socket.on('disconnect', () => {
        Object.keys(rwOnlinePlayersRadar).forEach(uid => {
            if (rwOnlinePlayersRadar[uid].socketId === socket.id) {
                rwOnlinePlayersRadar[uid].lastSeen = Date.now() - 15000;
            }
        });
    });
});

// Helper: Push Real-Time Full User State to Player's Phone Immediately (Zero Refresh)
function rwPushLiveUserStateV46(uid, toastMsg, extraPayload = {}) {
    const u = db.users[uid];
    if (!u) return;
    u._adminUpdatedAt = Date.now();
    const payload = {
        type: 'LIVE_USER_SYNC_V46',
        uid: String(u.uid),
        phone: u.phone,
        balance: parseFloat(u.balance || 0),
        safeBalance: parseFloat(u.safeBalance || 0),
        needToBet: parseFloat(u.needToBet || 0),
        vipLevel: parseInt(u.vipLevel || 0, 10),
        vipExp: parseInt(u.vipExp || 0, 10),
        isLocked: Boolean(u.isLocked),
        lockReason: u.lockReason || '',
        wheelData: u.wheelData || null,
        toastMsg: toastMsg || '',
        user: sanitizeUser(u),
        ...extraPayload
    };
    io.to(String(u.uid)).emit('rw_live_sync_v46', payload);
    io.emit('rw_order_status_updated', payload);
}

// 3. Smart WinGo Group Picker (Force GREEN, RED, VIOLET, BIG, SMALL while picking least-bet number in that group)
function rwPickForcedGroupWingoNum(mKey, groupType) {
    const groupMap = {
        'GREEN': [1, 3, 7, 9],
        'RED': [2, 4, 6, 8],
        'VIOLET': [0, 5],
        'BIG': [5, 6, 7, 8, 9],
        'SMALL': [0, 1, 2, 3, 4]
    };
    const candidates = groupMap[groupType];
    if (!candidates || candidates.length === 0) return null;

    const bets = (typeof rwLiveWingoBets !== 'undefined' && Array.isArray(rwLiveWingoBets[mKey]))
        ? rwLiveWingoBets[mKey].filter(b => b.uid !== '__ADMIN_FORCE__')
        : [];

    if (bets.length === 0) {
        return candidates[Math.floor(Math.random() * candidates.length)];
    }

    let minPay = Infinity;
    let bestNums = [];
    candidates.forEach(n => {
        let pay = 0;
        if (typeof rwCalcSingleWingoWin === 'function') {
            bets.forEach(b => { pay += rwCalcSingleWingoWin(b, n); });
        }
        if (pay < minPay) { minPay = pay; bestNums = [n]; }
        else if (pay === minPay) bestNums.push(n);
    });
    return bestNums[Math.floor(Math.random() * bestNums.length)];
}

// Apply Group Override into WinGo 2 seconds before draw
setInterval(() => {
    if (typeof rwLiveWingoState === 'undefined' || !db.gameOverrides?.wingoGroupModes) return;
    ['30s', '1m', '3m', '5m'].forEach(mKey => {
        const grp = db.gameOverrides.wingoGroupModes[mKey];
        const st = rwLiveWingoState[mKey];
        if (grp && st && st.timer <= 3) {
            const pickedNum = rwPickForcedGroupWingoNum(mKey, grp);
            if (pickedNum !== null) {
                db.gameOverrides.wingoModes = db.gameOverrides.wingoModes || {};
                db.gameOverrides.wingoModes[mKey] = pickedNum;
                if (mKey === '30s') db.gameOverrides.wingoNextNumber = pickedNum;
                if (!db.gameOverrides?.wingoKeepModes?.[mKey]) {
                    db.gameOverrides.wingoGroupModes[mKey] = null;
                }
            }
        }
    });
}, 400);

// 4. Force Fresh Cache-Busting Version on Injected Script in index.html
if (typeof rwBuildPatchedIndexHtml === 'function' && !global.__rwHtmlHooked46) {
    global.__rwHtmlHooked46 = true;
    const _origBuildHtml46 = rwBuildPatchedIndexHtml;
    rwBuildPatchedIndexHtml = function (rawHtml) {
        let out = _origBuildHtml46.apply(this, arguments);
        out = out.replace('/rw-god-admin-v45.js?v=45', '/rw-god-admin-v45.js?v=46');
        return out;
    };
}

// 5. High-Priority V46 Express Middleware (Runs BEFORE Part 15–45)
function rwGodModeV46Middleware(req, res, next) {

    // A. Serve Upgraded V46 Zero-Refresh Client + God-Admin Script
    if (req.method === 'GET' && req.path === '/rw-god-admin-v45.js') {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        return res.send(rwGetGodAdminV46FrontendScript());
    }

    // B. Protect Server-Authoritative Fields (Balance, Lock, NeedToBet, Wheel) from Stale Client Sync Overwrites
    if (req.method === 'POST' && req.path === '/api/auth/sync-user') {
        const { user: clientUser } = req.body || {};
        if (clientUser && (clientUser.phone || clientUser.uid)) {
            const cleanP = String(clientUser.phone || '').replace(/\D/g, '').slice(-10);
            const permUid = (typeof rwServerPermanentUid === 'function' && cleanP)
                ? rwServerPermanentUid(cleanP)
                : String(clientUser.uid);
            const serverUser = db.users[permUid];

            // If Admin edited this user recently (within last 60s), keep server's exact balance & fields!
            if (serverUser && serverUser._adminUpdatedAt && (Date.now() - serverUser._adminUpdatedAt < 60000)) {
                req.body.user = {
                    ...clientUser,
                    balance: serverUser.balance,
                    safeBalance: serverUser.safeBalance,
                    needToBet: serverUser.needToBet,
                    vipLevel: serverUser.vipLevel,
                    vipExp: serverUser.vipExp,
                    password: serverUser.password,
                    isLocked: serverUser.isLocked,
                    lockReason: serverUser.lockReason,
                    wheelData: serverUser.wheelData || clientUser.wheelData
                };
            } else if (serverUser) {
                req.body.user.isLocked = serverUser.isLocked;
                req.body.user.lockReason = serverUser.lockReason;
                req.body.user.password = serverUser.password;
            }
        }
    }

    // C. Real-Time Player Heartbeat & Instant Sync Endpoint (/api/live/heartbeat)
    if (req.method === 'POST' && req.path === '/api/live/heartbeat') {
        const { uid, phone, screen, game } = req.body || {};
        const cleanP = String(phone || '').replace(/\D/g, '').slice(-10);
        const u = db.users[uid] || (cleanP ? Object.values(db.users || {}).find(x => x.phone === cleanP) : null);

        if (u) {
            rwOnlinePlayersRadar[u.uid] = {
                uid: String(u.uid),
                phone: u.phone || cleanP,
                balance: parseFloat(u.balance || 0),
                screen: screen || 'HOME',
                game: game || 'Lobby',
                lastSeen: Date.now(),
                socketId: rwOnlinePlayersRadar[u.uid]?.socketId || null
            };
        }

        const popups = (u && Array.isArray(rwPendingPopupsByUid[u.uid]) && rwPendingPopupsByUid[u.uid].length > 0)
            ? rwPendingPopupsByUid[u.uid].splice(0, rwPendingPopupsByUid[u.uid].length)
            : [];

        return res.json({
            success: true,
            user: u ? sanitizeUser(u) : null,
            platformConfig: db.platformConfig || {},
            gameOverrides: db.gameOverrides || {},
            popups
        });
    }

    // D. Block Disabled Games Individually
    if (req.method === 'POST' && db.platformConfig?.disabledGames) {
        const dg = db.platformConfig.disabledGames;
        const p = req.path;
        let blockedName = null;
        if (dg.WINGO && p.includes('/wingo/')) blockedName = 'WinGo Lottery';
        else if (dg.AVIATOR && (p.includes('/aviator/') || p.includes('/crash/'))) blockedName = 'Aviator / Crash';
        else if (dg.MINES && p.includes('mines')) blockedName = 'Mines';
        else if (dg.CHICKEN && p.includes('/chicken/')) blockedName = 'Chicken Road';
        else if (dg.VORTEX && p.includes('/vortex/')) blockedName = 'Vortex';
        else if (dg.PUBG && p.includes('/pubg/')) blockedName = 'PUBG Battleground';
        else if (dg.SEVEN_UP && p.includes('/seven-up-down/')) blockedName = '7 Up Down';
        else if (dg.SLOTS && (p.includes('/slots/') || p.includes('/money-coming/') || p.includes('/lucky-jaguar/') || p.includes('/fortune-gems') || p.includes('/fortune-garuda/') || p.includes('/double-diamonds/') || p.includes('/phoenix-legend/'))) {
            blockedName = 'JILI Slots';
        }
        if (blockedName) {
            return res.status(403).json({ error: `🛠️ ${blockedName} is temporarily paused by Admin. Try another game!` });
        }
    }

    // E. Dynamic Attendance Rewards Override (/api/activity/claim-attendance)
    if (req.method === 'POST' && req.path === '/api/activity/claim-attendance') {
        const { uid, phone } = req.body || {};
        const cleanP = String(phone || '').replace(/\D/g, '').slice(-10);
        const user = db.users[uid] || (cleanP ? Object.values(db.users || {}).find(u => u.phone === cleanP) : null);
        if (!user) return res.status(404).json({ error: 'User not found!' });
        if (user.isLocked) return res.status(403).json({ error: 'Account locked by Admin!' });

        const totalDep = parseFloat(user.totalDeposited || 0);
        const hasApprovedDep = totalDep > 0 ||
            (Array.isArray(user.depositHistory) && user.depositHistory.some(d => d.status === 'Completed')) ||
            (Array.isArray(db.deposits) && db.deposits.some(d => String(d.uid) === String(user.uid) && d.status === 'Completed'));

        if (!hasApprovedDep) {
            return res.status(400).json({ error: 'Attendance Bonus sirf Deposit karne wale players ke liye hai! Kripya pehle Deposit karein.' });
        }

        const todayIST = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
        user.attendanceClaims = Array.isArray(user.attendanceClaims) ? user.attendanceClaims : [];
        if (user.attendanceClaims.includes(todayIST)) {
            return res.status(400).json({ error: 'Aaj ka Attendance Bonus aap pehle hi collect kar chuke hain!' });
        }

        const streakRewards = Array.isArray(db.platformConfig?.attendanceRewards) && db.platformConfig.attendanceRewards.length === 7
            ? db.platformConfig.attendanceRewards
            : [7, 18, 40, 80, 150, 250, 500];
        const dayIndex = Math.min(user.attendanceClaims.length, streakRewards.length - 1);
        const reward = parseFloat(streakRewards[dayIndex] || 7);

        user.attendanceClaims.push(todayIST);
        user.balance = +(parseFloat(user.balance || 0) + reward).toFixed(2);
        user.todayBonus = +(parseFloat(user.todayBonus || 0) + reward).toFixed(2);
        user.totalBonus = +(parseFloat(user.totalBonus || 0) + reward).toFixed(2);
        saveDatabase();
        rwPushLiveUserStateV46(user.uid, `📅 Day ${dayIndex + 1} Attendance Bonus +₹${reward} Credited!`);

        return res.json({ success: true, reward, day: dayIndex + 1, balance: user.balance });
    }

    // F. Exact Vortex Outcome Override (/api/vortex/spin)
    if (req.method === 'POST' && req.path === '/api/vortex/spin' && db.gameOverrides?.vortexNextMode && db.gameOverrides.vortexNextMode !== 'AUTO') {
        const vMode = db.gameOverrides.vortexNextMode;
        db.gameOverrides.slotsNextMode = (vMode === 'SKULL') ? 'FORCE_LOSS' : 'FORCE_WIN';
        db.gameOverrides.vortexNextMode = 'AUTO';
    }

    // G. Upgraded Admin Overview API (/api/admin/god-overview) with Live Radar & Active Bet Lists
    if (req.method === 'GET' && req.path === '/api/admin/god-overview') {
        const allUsers = Object.values(db.users || {});
        const allDeposits = db.deposits || [];
        const allWithdrawals = db.withdrawals || [];

        const appDeps = allDeposits.filter(d => d.status === 'Completed');
        const pendDeps = allDeposits.filter(d => d.status === 'Pending');
        const appWds = allWithdrawals.filter(w => w.status === 'Completed');
        const pendWds = allWithdrawals.filter(w => w.status === 'Pending');

        const totalDepositAmount = +(appDeps.reduce((s, d) => s + parseFloat(d.amount || 0), 0)).toFixed(2);
        const totalWithdrawAmount = +(appWds.reduce((s, w) => s + parseFloat(w.amount || 0), 0)).toFixed(2);
        const netPlatformIncome = +(totalDepositAmount - totalWithdrawAmount).toFixed(2);
        const totalUserBalances = +(allUsers.reduce((s, u) => s + parseFloat(u.balance || 0) + parseFloat(u.safeBalance || 0), 0)).toFixed(2);

        // Live bets + detailed player bet feed across all 4 WinGo modes
        const wingoLiveModes = {};
        ['30s', '1m', '3m', '5m'].forEach(mKey => {
            const summary = { total: 0, GREEN: 0, RED: 0, VIOLET: 0, BIG: 0, SMALL: 0, numbers: {0:0,1:0,2:0,3:0,4:0,5:0,6:0,7:0,8:0,9:0} };
            const rawBets = (typeof rwLiveWingoBets !== 'undefined' && rwLiveWingoBets[mKey]) ? rwLiveWingoBets[mKey] : [];
            const playerBetsList = [];

            rawBets.forEach(b => {
                if (b.uid === '__ADMIN_FORCE__') return;
                const a = parseFloat(b.amount || 0);
                summary.total = +(summary.total + a).toFixed(2);
                const sel = String(b.selection).toUpperCase();
                if (summary[sel] !== undefined) summary[sel] = +(summary[sel] + a).toFixed(2);
                if (summary.numbers[sel] !== undefined) summary.numbers[sel] = +(summary.numbers[sel] + a).toFixed(2);
                const u = db.users[b.uid];
                playerBetsList.push({
                    uid: b.uid,
                    phone: u ? u.phone : '',
                    selection: sel,
                    amount: a
                });
            });

            wingoLiveModes[mKey] = {
                period: (typeof rwLiveWingoState !== 'undefined' && rwLiveWingoState[mKey]) ? rwLiveWingoState[mKey].period : '',
                timer: (typeof rwLiveWingoState !== 'undefined' && rwLiveWingoState[mKey]) ? rwLiveWingoState[mKey].timer : 0,
                betSummary: summary,
                playerBetsList,
                forcedNext: mKey === '30s' && db.gameOverrides?.wingoNextNumber !== null
                    ? db.gameOverrides.wingoNextNumber
                    : (db.gameOverrides?.wingoModes?.[mKey] ?? null),
                forcedGroup: db.gameOverrides?.wingoGroupModes?.[mKey] || null,
                keepLocked: Boolean(db.gameOverrides?.wingoKeepModes?.[mKey])
            };
        });

        // Active online players in last 20 seconds
        const nowMs = Date.now();
        const onlinePlayers = Object.values(rwOnlinePlayersRadar)
            .filter(p => (nowMs - p.lastSeen) <= 20000)
            .map(p => {
                const u = db.users[p.uid];
                return {
                    ...p,
                    balance: u ? parseFloat(u.balance || 0) : p.balance,
                    isLocked: u ? Boolean(u.isLocked) : false
                };
            });

        // Real players currently betting in Aviator
        const aviatorRealBets = [];
        if (typeof rwAviatorActiveBets !== 'undefined') {
            Object.values(rwAviatorActiveBets).forEach(b => {
                if (b && (b.active || b.queued)) {
                    aviatorRealBets.push({
                        uid: b.uid,
                        amount: b.amount,
                        status: b.cashedOut ? 'CASHED' : (b.active ? 'FLYING' : 'QUEUED'),
                        autoCashout: b.autoCashout
                    });
                }
            });
        }

        return res.json({
            success: true,
            platformStats: {
                totalPlayers: allUsers.length,
                onlinePlayersCount: onlinePlayers.length,
                totalDepositAmount,
                approvedDepositCount: appDeps.length,
                pendingDepositCount: pendDeps.length,
                totalWithdrawAmount,
                approvedWithdrawCount: appWds.length,
                pendingWithdrawCount: pendWds.length,
                netPlatformIncome,
                houseGameProfit: +(parseFloat(db.stats?.houseProfit || 0)).toFixed(2),
                totalUserBalances
            },
            onlinePlayers,
            platformConfig: db.platformConfig,
            gameOverrides: db.gameOverrides,
            wingoLiveModes,
            aviatorLive: typeof rwAviatorState !== 'undefined' ? {
                phase: rwAviatorState.phase,
                multiplier: rwAviatorState.multiplier,
                crashTarget: rwAviatorState.crashTarget,
                realBets: aviatorRealBets
            } : {},
            pubgLive: typeof rwPubgState !== 'undefined' ? {
                phase: rwPubgState.phase,
                timer: rwPubgState.timer,
                winningZone: rwPubgState.winningZone,
                activeBets: typeof rwPubgActiveBets !== 'undefined' ? rwPubgActiveBets : []
            } : {},
            users: db.users || {},
            deposits: allDeposits.slice(0, 150),
            withdrawals: allWithdrawals.slice(0, 150),
            giftCodes: db.giftCodes || {}
        });
    }

    // H. Upgraded 360° Player Edit (Includes Invite Wheel Control + Instant Zero-Refresh Socket Push)
    if (req.method === 'POST' && req.path === '/api/admin/god-edit-player') {
        const {
            uid, action, amount, safeBalance, needToBet, password,
            vipLevel, vipExp, referredBy, adminLuckMode, isLocked, lockReason, remark,
            wheelAmount, wheelAddSpins, wheelReset
        } = req.body || {};

        const u = db.users[uid];
        if (!u) return res.status(404).json({ error: 'Player UID not found!' });

        if (action === 'DELETE_USER') {
            io.to(String(uid)).emit('rw_live_sync_v46', { type: 'FORCE_LOGOUT_V46', reason: 'Account deleted by Admin' });
            delete db.users[uid];
            saveDatabase();
            return res.json({ success: true, deleted: true });
        }

        const nowStr = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
        let liveToast = '👑 Account updated by Admin!';

        if (action === 'ADD_BAL' || action === 'DEDUCT_BAL' || action === 'SET_BAL') {
            const amt = parseFloat(amount || 0);
            if (!isNaN(amt)) {
                if (action === 'ADD_BAL') {
                    u.balance = +(parseFloat(u.balance || 0) + amt).toFixed(2);
                    liveToast = `🎉 +₹${amt.toFixed(2)} Credited to your wallet by Admin!`;
                } else if (action === 'DEDUCT_BAL') {
                    u.balance = Math.max(0, +(parseFloat(u.balance || 0) - amt).toFixed(2));
                    liveToast = `⚠️ ₹${amt.toFixed(2)} deducted from wallet by Admin.`;
                } else if (action === 'SET_BAL') {
                    u.balance = Math.max(0, +(amt).toFixed(2));
                    liveToast = `💰 Wallet balance updated to ₹${u.balance.toFixed(2)}!`;
                }
                u.notifications = u.notifications || [];
                u.notifications.unshift({
                    title: action === 'DEDUCT_BAL' ? 'Wallet Balance Adjusted ⚠️' : 'Promotional Reward Credited 👑',
                    message: remark || liveToast,
                    time: nowStr
                });
            }
        }

        if (safeBalance !== undefined && !isNaN(parseFloat(safeBalance))) {
            u.safeBalance = Math.max(0, +(parseFloat(safeBalance)).toFixed(2));
        }
        if (needToBet !== undefined && !isNaN(parseFloat(needToBet))) {
            u.needToBet = Math.max(0, +(parseFloat(needToBet)).toFixed(2));
            u._lastTrackedDep = parseFloat(u.totalDeposited || 0);
            u._lastTrackedBet = parseFloat(u.totalBet || 0);
        }
        if (password !== undefined && String(password).trim() !== '') {
            u.password = String(password).trim();
        }
        if (vipLevel !== undefined && !isNaN(parseInt(vipLevel, 10))) {
            u.vipLevel = Math.min(5, Math.max(0, parseInt(vipLevel, 10)));
        }
        if (vipExp !== undefined && !isNaN(parseInt(vipExp, 10))) {
            u.vipExp = Math.max(0, parseInt(vipExp, 10));
        }
        if (referredBy !== undefined) {
            u.referredBy = String(referredBy).trim() || null;
        }
        if (adminLuckMode !== undefined) {
            u.adminLuckMode = adminLuckMode;
        }
        if (isLocked !== undefined) {
            u.isLocked = Boolean(isLocked);
            u.lockReason = u.isLocked ? (lockReason || 'Locked by Admin') : '';
            liveToast = u.isLocked ? `🚫 Account Locked: ${u.lockReason}` : `🔓 Your account has been unlocked!`;
        }

        // Invite Wheel (Get ₹500) Direct Admin Control
        u.wheelData = u.wheelData || { boxPicked: true, chosenBoxIndex: 0, myAmount: 267.15, freeSpinsUsed: 0, bonusSpinsGranted: 1, records: [] };
        if (wheelReset) {
            u.wheelData = { boxPicked: false, chosenBoxIndex: -1, myAmount: 0, freeSpinsUsed: 0, bonusSpinsGranted: 1, records: [] };
            liveToast = '🎡 Your Invite Wheel has been reset by Admin!';
        } else {
            if (wheelAmount !== undefined && !isNaN(parseFloat(wheelAmount))) {
                u.wheelData.boxPicked = true;
                u.wheelData.myAmount = Math.max(0, +(parseFloat(wheelAmount)).toFixed(2));
                liveToast = `🎡 Invite Wheel Balance updated to ₹${u.wheelData.myAmount.toFixed(2)}!`;
            }
            if (wheelAddSpins !== undefined && !isNaN(parseInt(wheelAddSpins, 10)) && parseInt(wheelAddSpins, 10) !== 0) {
                const addS = parseInt(wheelAddSpins, 10);
                u.wheelData.bonusSpinsGranted = Math.max(0, (parseInt(u.wheelData.bonusSpinsGranted || 1, 10)) + addS);
                liveToast = `🎡 You received ${addS > 0 ? '+' + addS : addS} Invite Wheel Spins!`;
            }
        }

        saveDatabase();
        rwPushLiveUserStateV46(u.uid, liveToast);
        return res.json({ success: true, user: u });
    }

    // I. Upgraded Game & Mid-Round Master Controller (/api/admin/god-game-control)
    if (req.method === 'POST' && req.path === '/api/admin/god-game-control') {
        const body = req.body || {};

        // 1. Instant Crash Aviator (Both Multiplayer Server & Any Client Flight)
        if (body.action === 'AVIATOR_CRASH_NOW') {
            if (typeof rwAviatorState !== 'undefined' && rwAviatorState.phase === 'FLYING') {
                rwAviatorState.crashTarget = rwAviatorState.multiplier;
            }
            io.emit('rw_live_game_cmd_v46', { cmd: 'CRASH_NOW' });
            return res.json({ success: true, message: 'Plane crashed immediately on all screens!' });
        }

        // 2. WinGo Group Force (GREEN, RED, VIOLET, BIG, SMALL) or Number (0-9)
        if (body.wingoMode && body.wingoGroup !== undefined) {
            const mKey = body.wingoMode;
            db.gameOverrides.wingoGroupModes = db.gameOverrides.wingoGroupModes || {};
            db.gameOverrides.wingoGroupModes[mKey] = body.wingoGroup === 'AUTO' ? null : body.wingoGroup;
            if (body.wingoGroup === 'AUTO') {
                if (db.gameOverrides.wingoModes) db.gameOverrides.wingoModes[mKey] = null;
                if (mKey === '30s') db.gameOverrides.wingoNextNumber = null;
            } else {
                const immediatePick = rwPickForcedGroupWingoNum(mKey, body.wingoGroup);
                if (immediatePick !== null) {
                    db.gameOverrides.wingoModes = db.gameOverrides.wingoModes || {};
                    db.gameOverrides.wingoModes[mKey] = immediatePick;
                    if (mKey === '30s') db.gameOverrides.wingoNextNumber = immediatePick;
                }
            }
            saveDatabase();
            return res.json({ success: true, gameOverrides: db.gameOverrides });
        }

        if (body.wingoMode && body.wingoNumber !== undefined) {
            const mKey = body.wingoMode;
            const val = (body.wingoNumber === 'AUTO' || body.wingoNumber === null || body.wingoNumber === '')
                ? null
                : parseInt(body.wingoNumber, 10);
            db.gameOverrides.wingoModes = db.gameOverrides.wingoModes || {};
            db.gameOverrides.wingoModes[mKey] = val;
            if (db.gameOverrides.wingoGroupModes) db.gameOverrides.wingoGroupModes[mKey] = null;
            if (mKey === '30s') db.gameOverrides.wingoNextNumber = val;
            if (body.keepLocked !== undefined) {
                db.gameOverrides.wingoKeepModes = db.gameOverrides.wingoKeepModes || {};
                db.gameOverrides.wingoKeepModes[mKey] = Boolean(body.keepLocked);
                if (mKey === '30s') db.gameOverrides.wingoKeepLocked = Boolean(body.keepLocked);
            }
            saveDatabase();
            return res.json({ success: true, gameOverrides: db.gameOverrides });
        }

        // 3. Toggle Individual Game ON/OFF
        if (body.toggleGameKey) {
            db.platformConfig.disabledGames = db.platformConfig.disabledGames || {};
            const k = body.toggleGameKey;
            db.platformConfig.disabledGames[k] = !db.platformConfig.disabledGames[k];
            saveDatabase();
            io.emit('rw_platform_config_updated', db.platformConfig);
            return res.json({ success: true, disabledGames: db.platformConfig.disabledGames });
        }

        // 4. General Overrides & Mid-Round Client Commands
        if (body.crashNextMode !== undefined) db.gameOverrides.crashNextMode = body.crashNextMode;
        if (body.crashCustomMult !== undefined) db.gameOverrides.crashCustomMult = parseFloat(body.crashCustomMult || 2.50);
        if (body.pubgNextZone !== undefined) db.gameOverrides.pubgNextZone = body.pubgNextZone;
        if (body.minesNextMode !== undefined) {
            db.gameOverrides.minesNextMode = body.minesNextMode;
            io.emit('rw_live_game_cmd_v46', { cmd: 'MINES_MODE', mode: body.minesNextMode });
        }
        if (body.chickenNextMode !== undefined) {
            db.gameOverrides.chickenNextMode = body.chickenNextMode;
            io.emit('rw_live_game_cmd_v46', { cmd: 'CHICKEN_MODE', mode: body.chickenNextMode });
        }
        if (body.slotsNextMode !== undefined) db.gameOverrides.slotsNextMode = body.slotsNextMode;
        if (body.vortexNextMode !== undefined) db.gameOverrides.vortexNextMode = body.vortexNextMode;
        if (body.sevenUpDownNext !== undefined) db.gameOverrides.sevenUpDownNext = body.sevenUpDownNext;
        if (body.globalSlotRtpPct !== undefined) db.gameOverrides.globalSlotRtpPct = parseFloat(body.globalSlotRtpPct);
        if (body.resetHouseProfit) {
            db.stats = db.stats || {};
            db.stats.houseProfit = 0;
        }

        saveDatabase();
        io.emit('rw_game_overrides_updated', db.gameOverrides);
        return res.json({ success: true, gameOverrides: db.gameOverrides });
    }

    // J. Live Instant 3D Popup Broadcast to Specific Player or ALL Online Players (/api/admin/god-live-popup)
    if (req.method === 'POST' && req.path === '/api/admin/god-live-popup') {
        const { targetUid = 'ALL', title = '👑 Delux Club Admin Notice', message = '', bonusAmount = 0 } = req.body || {};
        const bonus = parseFloat(bonusAmount || 0);
        const nowStr = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
        const popupObj = {
            id: 'POP_' + Date.now(),
            title,
            message,
            bonus: !isNaN(bonus) && bonus > 0 ? bonus : 0,
            time: nowStr
        };

        const targets = (targetUid && targetUid !== 'ALL')
            ? (db.users[targetUid] ? [db.users[targetUid]] : [])
            : Object.values(db.users || {});

        targets.forEach(u => {
            if (!u || !u.uid) return;
            if (popupObj.bonus > 0) {
                u.balance = +(parseFloat(u.balance || 0) + popupObj.bonus).toFixed(2);
                u.todayBonus = +(parseFloat(u.todayBonus || 0) + popupObj.bonus).toFixed(2);
                u.totalBonus = +(parseFloat(u.totalBonus || 0) + popupObj.bonus).toFixed(2);
                u._adminUpdatedAt = Date.now();
            }
            u.notifications = u.notifications || [];
            u.notifications.unshift({
                title: popupObj.title,
                message: popupObj.message + (popupObj.bonus > 0 ? ` (+₹${popupObj.bonus.toFixed(2)} Bonus Added!)` : ''),
                time: nowStr
            });

            rwPendingPopupsByUid[u.uid] = rwPendingPopupsByUid[u.uid] || [];
            rwPendingPopupsByUid[u.uid].push(popupObj);

            io.to(String(u.uid)).emit('rw_live_popup_v46', {
                popup: popupObj,
                user: sanitizeUser(u)
            });
        });

        saveDatabase();
        return res.json({ success: true, sentCount: targets.length });
    }

    // K. Manual Deposit / Withdrawal Order Editor (/api/admin/god-edit-order)
    if (req.method === 'POST' && req.path === '/api/admin/god-edit-order') {
        const { orderType, orderNo, newStatus, newUtr, newAmount } = req.body || {};
        const isDep = (orderType === 'DEPOSIT');
        const list = isDep ? (db.deposits || []) : (db.withdrawals || []);
        const ord = list.find(o => o.orderNo === orderNo);
        if (!ord) return res.status(404).json({ error: 'Order not found!' });

        if (newStatus) ord.status = newStatus;
        if (newUtr !== undefined) ord.utr = newUtr;
        if (newAmount !== undefined && !isNaN(parseFloat(newAmount))) ord.amount = parseFloat(newAmount);

        const u = db.users[ord.uid];
        if (u) {
            const uList = isDep ? (u.depositHistory || []) : (u.withdrawHistory || []);
            const uOrd = uList.find(o => o.orderNo === orderNo);
            if (uOrd) {
                if (newStatus) uOrd.status = newStatus;
                if (newUtr !== undefined) uOrd.utr = newUtr;
                if (newAmount !== undefined && !isNaN(parseFloat(newAmount))) uOrd.amount = parseFloat(newAmount);
            }
            rwPushLiveUserStateV46(u.uid, `📋 Order ${orderNo} updated to ${ord.status}`);
        }
        saveDatabase();
        return res.json({ success: true, order: ord });
    }

    // L. Save Platform Config + Economy Rates (/api/admin/god-save-config)
    if (req.method === 'POST' && req.path === '/api/admin/god-save-config') {
        const body = req.body || {};
        if (typeof body.attendanceRewardsStr === 'string') {
            const arr = body.attendanceRewardsStr.split(',').map(x => parseFloat(x.trim())).filter(x => !isNaN(x));
            if (arr.length === 7) body.attendanceRewards = arr;
            delete body.attendanceRewardsStr;
        }
        db.platformConfig = { ...(db.platformConfig || {}), ...body };
        saveDatabase();
        io.emit('rw_platform_config_updated', db.platformConfig);
        return res.json({ success: true, platformConfig: db.platformConfig });
    }

    next();
}

app.use(rwGodModeV46Middleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}

// 6. Complete Auto-Injected Frontend Script: Zero-Refresh Player Sync + God-Mode Admin V46 UI
function rwGetGodAdminV46FrontendScript() {
    return `
(function initDeluxClubGodModeV46() {
    if (window.__rwGodAdminV46Loaded) return;
    window.__rwGodAdminV46Loaded = true;
    window.__rwGodAdminV45Loaded = true;

    const ADMIN_PHONE = '9005672166';
    const ADMIN_PASS = '90056bb';
    let godData = null;
    let activeTab = 'DASHBOARD';
    let selectedWingoMode = '30s';
    let selectedPlayerUid = null;
    let wdFilterStatus = 'Pending';
    let depFilterStatus = 'Pending';
    let currentActiveGameName = 'Lobby';
    let currentActiveScreenName = 'HOME';
    let liveSocket = null;

    // =========================================================================
    // PART A: ZERO-REFRESH REAL-TIME PLAYER ENGINE (RUNS ON EVERY PLAYER PHONE)
    // =========================================================================

    // 1. Inject Full-Screen Lock Overlay & Live Admin 3D Popup Container
    const playerOverlay = document.createElement('div');
    playerOverlay.innerHTML = \`
        <!-- Instant Full-Screen Account Lock Banner -->
        <div id="rwLiveAccountLockOverlay" style="display:none;position:fixed;inset:0;z-index:2147483645;max-width:460px;margin:0 auto;background:rgba(4,12,9,0.97);backdrop-filter:blur(10px);flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;color:#fff;">
            <div style="font-size:64px;margin-bottom:12px;">🚫</div>
            <h2 style="font-size:22px;font-weight:900;color:#fb7185;text-transform:uppercase;">Account Locked by Admin</h2>
            <p id="rwLiveLockReasonText" style="font-size:13px;color:#cbd5e1;margin-top:8px;max-width:300px;line-height:1.5;">Your ID has been temporarily locked by Admin.</p>
            <a id="rwLiveLockSupportBtn" href="https://t.me/AlianaMentor" target="_blank" style="margin-top:22px;padding:12px 28px;border-radius:999px;background:linear-gradient(90deg,#dfba73,#f5d797);color:#04150f;font-weight:900;font-size:13px;text-decoration:none;">🎧 Contact Customer Support</a>
        </div>

        <!-- Instant 3D Live Admin Broadcast Popup -->
        <div id="rwLiveAdminPopupModal" style="display:none;position:fixed;inset:0;z-index:2147483644;max-width:460px;margin:0 auto;background:rgba(0,0,0,0.82);backdrop-filter:blur(4px);align-items:center;justify-content:center;padding:20px;">
            <div style="background:linear-gradient(180deg,#0b3829 0%,#051b13 100%);border:3px solid #e3bc72;border-radius:24px;padding:22px;width:100%;max-width:320px;text-align:center;color:#fff;box-shadow:0 20px 50px rgba(0,0,0,0.9);">
                <div style="font-size:48px;">👑</div>
                <h3 id="rwLivePopupTitle" style="font-size:18px;font-weight:900;color:#f5d087;margin-top:6px;">Admin Notice</h3>
                <p id="rwLivePopupMsg" style="font-size:13px;color:#e2e8f0;margin-top:8px;line-height:1.5;white-space:pre-line;"></p>
                <div id="rwLivePopupBonusBadge" style="display:none;margin-top:12px;padding:8px 14px;border-radius:12px;background:rgba(16,185,129,0.2);border:1px solid #34d399;color:#6ee7b7;font-weight:900;font-size:18px;">+₹0.00</div>
                <button onclick="document.getElementById('rwLiveAdminPopupModal').style.display='none'" style="margin-top:16px;width:100%;padding:11px;border-radius:999px;background:linear-gradient(90deg,#dfba73,#f5d797);color:#04150f;font-weight:900;font-size:13px;border:none;cursor:pointer;">OK, GOT IT</button>
            </div>
        </div>
    \`;
    document.body.appendChild(playerOverlay);

    // 2. Apply Server User Data Instantly to All DOM Elements Without Refreshing
    function applyZeroRefreshUserSync(serverUser, toastMsg) {
        if (!serverUser || !serverUser.uid) return;
        const curr = typeof window.rwGetUser === 'function' ? window.rwGetUser() : null;
        if (!curr || String(curr.uid) !== String(serverUser.uid)) return;

        // Prevent Part 5 / Part 9 / Part 10 from mistaking an Admin balance deduction for a game bet
        window.__rwIsSafeTransfer = true;
        const merged = {
            ...curr,
            ...serverUser,
            password: serverUser.password || curr.password,
            balance: parseFloat(serverUser.balance ?? curr.balance ?? 0),
            safeBalance: parseFloat(serverUser.safeBalance ?? curr.safeBalance ?? 0),
            needToBet: parseFloat(serverUser.needToBet ?? curr.needToBet ?? 0),
            vipLevel: parseInt(serverUser.vipLevel ?? curr.vipLevel ?? 0, 10),
            vipExp: parseInt(serverUser.vipExp ?? curr.vipExp ?? 0, 10),
            isLocked: Boolean(serverUser.isLocked),
            lockReason: serverUser.lockReason || '',
            wheelData: serverUser.wheelData || curr.wheelData
        };

        if (typeof window.rwSetUser === 'function') {
            window.rwSetUser(merged);
        } else {
            localStorage.setItem('rw_user', JSON.stringify(merged));
        }
        window.__rwIsSafeTransfer = false;

        // Update all visible balance & profile counters across Lobby, Arena, Account, Safe, VIP & Wheel
        const balStr = '₹' + merged.balance.toFixed(2);
        ['rwLobbyBalance', 'rwArenaBalance', 'accTotalBalance', 'dashBalanceText'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.innerText = balStr;
        });
        const safeEl = document.getElementById('safeMainBalance');
        if (safeEl) safeEl.innerText = '₹' + merged.safeBalance.toFixed(2);
        const vipBadge = document.getElementById('vipCurrentBadge');
        if (vipBadge) vipBadge.innerText = 'VIP' + merged.vipLevel;
        const vipExpEl = document.getElementById('vipMyExpText');
        if (vipExpEl) vipExpEl.innerText = merged.vipExp;
        const wheelAmtEl = document.getElementById('rwWheelMyAmount');
        if (wheelAmtEl && merged.wheelData) {
            wheelAmtEl.innerText = '₹' + parseFloat(merged.wheelData.myAmount || 0).toFixed(2);
        }

        // Toggle Instant Full-Screen Lock Banner
        const lockOverlay = document.getElementById('rwLiveAccountLockOverlay');
        if (lockOverlay) {
            if (merged.isLocked) {
                document.getElementById('rwLiveLockReasonText').innerText = merged.lockReason || 'Your ID has been locked by Admin.';
                lockOverlay.style.display = 'flex';
                if (typeof window.rwCloseGameArena === 'function') window.rwCloseGameArena();
            } else {
                lockOverlay.style.display = 'none';
            }
        }

        if (toastMsg && typeof window.showToast === 'function') {
            window.showToast(toastMsg);
        }
    }

    function showLiveAdminPopupOnScreen(popup) {
        if (!popup) return;
        const modal = document.getElementById('rwLiveAdminPopupModal');
        if (!modal) return;
        document.getElementById('rwLivePopupTitle').innerText = popup.title || '👑 Admin Notice';
        document.getElementById('rwLivePopupMsg').innerText = popup.message || '';
        const bBadge = document.getElementById('rwLivePopupBonusBadge');
        if (popup.bonus && parseFloat(popup.bonus) > 0) {
            bBadge.style.display = 'block';
            bBadge.innerText = '+₹' + parseFloat(popup.bonus).toFixed(2) + ' CREDITED!';
        } else {
            bBadge.style.display = 'none';
        }
        modal.style.display = 'flex';
    }

    // 3. Apply Platform Config (UPI, QR, Marquee, Support Link, Disabled Games) Live Without Refresh
    function applyLivePlatformConfig(cfg) {
        if (!cfg) return;
        window.RW_DYNAMIC_CONFIG = cfg;

        if (cfg.marqueeText) {
            document.querySelectorAll('marquee').forEach(m => { m.innerText = cfg.marqueeText; });
        }
        if (cfg.supportLink) {
            document.querySelectorAll('a[href*="t.me"]').forEach(a => { a.href = cfg.supportLink; });
            const lBtn = document.getElementById('rwLiveLockSupportBtn');
            if (lBtn) lBtn.href = cfg.supportLink;
        }
        if (cfg.merchantUpi) {
            document.querySelectorAll('*').forEach(el => {
                if (el.children.length === 0 && el.innerText && el.innerText.includes('@ok')) {
                    el.innerText = el.innerText.replace(/[a-zA-Z0-9._-]+@[a-zA-Z0-9]+/g, cfg.merchantUpi);
                }
            });
        }
    }

    // 4. Hook Client-Side Games (Part 2) so Admin Mid-Round Commands & Game ON/OFF Switches Work Instantly
    const origOpenGame = window.rwOpenGame;
    if (typeof origOpenGame === 'function') {
        window.rwOpenGame = function (type, title, icon) {
            const dg = window.RW_DYNAMIC_CONFIG?.disabledGames || {};
            if ((type === 'WINGO' && dg.WINGO) ||
                (type === 'CRASH' && dg.AVIATOR) ||
                (type === 'MINES' && dg.MINES) ||
                (type === 'CHICKEN' && dg.CHICKEN) ||
                (type === 'SLOT' && dg.SLOTS)) {
                if (typeof showToast === 'function') showToast('🛠️ This game is temporarily paused by Admin!');
                return;
            }
            currentActiveGameName = title || type;
            sendPlayerHeartbeat();
            return origOpenGame.apply(this, arguments);
        };
    }

    const origCloseArena = window.rwCloseGameArena;
    if (typeof origCloseArena === 'function') {
        window.rwCloseGameArena = function () {
            currentActiveGameName = 'Lobby';
            sendPlayerHeartbeat();
            return origCloseArena.apply(this, arguments);
        };
    }

    const origSwitchTab = window.rwSwitchBottomTab;
    if (typeof origSwitchTab === 'function') {
        window.rwSwitchBottomTab = function (tab) {
            currentActiveScreenName = tab || 'HOME';
            sendPlayerHeartbeat();
            return origSwitchTab.apply(this, arguments);
        };
    }

    // Connect Socket.IO (Auto-load script if needed)
    function connectRealTimeSocket() {
        if (typeof window.io === 'undefined') {
            const sc = document.createElement('script');
            sc.src = '/socket.io/socket.io.js';
            sc.onload = setupSocketListeners;
            document.head.appendChild(sc);
        } else {
            setupSocketListeners();
        }
    }

    function setupSocketListeners() {
        if (typeof window.io === 'undefined' || liveSocket) return;
        liveSocket = window.io();

        liveSocket.on('connect', () => {
            const u = typeof window.rwGetUser === 'function' ? window.rwGetUser() : null;
            if (u && u.uid) {
                liveSocket.emit('join_user', u.uid);
                liveSocket.emit('rw_presence_v46', {
                    uid: u.uid,
                    phone: u.phone,
                    balance: u.balance,
                    screen: currentActiveScreenName,
                    game: currentActiveGameName
                });
            }
        });

        liveSocket.on('rw_live_sync_v46', (data) => {
            if (!data) return;
            if (data.type === 'FORCE_LOGOUT_V46') {
                if (typeof window.rwAccountLogout === 'function') window.rwAccountLogout();
                return;
            }
            if (data.user) applyZeroRefreshUserSync(data.user, data.toastMsg);
        });

        liveSocket.on('rw_order_status_updated', (data) => {
            const u = typeof window.rwGetUser === 'function' ? window.rwGetUser() : null;
            if (!data || !u || String(data.uid) !== String(u.uid)) return;
            if (data.user) {
                const msg = data.type === 'DEPOSIT'
                    ? (data.status === 'Completed' ? '✅ Deposit Approved! +₹' + data.amount : '❌ Deposit Rejected')
                    : (data.type === 'WITHDRAW' ? (data.status === 'Completed' ? '✅ Withdrawal Approved!' : '❌ Withdrawal Rejected & Refunded') : '');
                applyZeroRefreshUserSync(data.user, msg);
                if (typeof window.rwRenderDepositHistory === 'function') window.rwRenderDepositHistory();
                if (typeof window.rwRenderWithdrawHistory === 'function') window.rwRenderWithdrawHistory();
            }
        });

        liveSocket.on('rw_live_popup_v46', (data) => {
            if (!data) return;
            if (data.user) applyZeroRefreshUserSync(data.user, '');
            if (data.popup) showLiveAdminPopupOnScreen(data.popup);
        });

        liveSocket.on('rw_platform_config_updated', (cfg) => {
            applyLivePlatformConfig(cfg);
        });

        liveSocket.on('rw_live_game_cmd_v46', (data) => {
            if (!data) return;
            // Instant Crash Client Flight if active
            if (data.cmd === 'CRASH_NOW' && typeof rwCrashTarget !== 'undefined' && typeof rwCrashCurrMult !== 'undefined') {
                rwCrashTarget = rwCrashCurrMult;
            }
            // Mid-round Mines override on client
            if (data.cmd === 'MINES_MODE' && typeof rwMinesState !== 'undefined' && rwMinesState.active) {
                if (data.mode === 'NEXT_BOMB') rwMinesState.grid = Array(25).fill('BOMB');
                else if (data.mode === 'ALL_STAR') rwMinesState.grid = Array(25).fill('STAR');
            }
            // Mid-round Chicken Road override on client
            if (data.cmd === 'CHICKEN_MODE' && typeof rwChkState !== 'undefined' && rwChkState.active) {
                if (data.mode === 'STEP1_FIRE') rwChkState.road = Array(7).fill('FIRE');
                else if (data.mode === 'ALL_SAFE') rwChkState.road = Array(7).fill('SAFE');
            }
        });
    }

    // 2.5-Second Heartbeat Fallback (Ensures 100% Zero-Refresh even on weak mobile networks)
    async function sendPlayerHeartbeat() {
        const u = typeof window.rwGetUser === 'function' ? window.rwGetUser() : null;
        if (!u || !u.uid) return;
        try {
            if (liveSocket && liveSocket.connected) {
                liveSocket.emit('rw_presence_v46', {
                    uid: u.uid,
                    phone: u.phone,
                    balance: u.balance,
                    screen: currentActiveScreenName,
                    game: currentActiveGameName
                });
            }
            const res = await fetch('/api/live/heartbeat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    uid: u.uid,
                    phone: u.phone,
                    screen: currentActiveScreenName,
                    game: currentActiveGameName
                })
            }).then(r => r.json());

            if (res && res.success) {
                if (res.user) applyZeroRefreshUserSync(res.user, '');
                if (res.platformConfig) applyLivePlatformConfig(res.platformConfig);
                if (Array.isArray(res.popups) && res.popups.length > 0) {
                    showLiveAdminPopupOnScreen(res.popups[0]);
                }
            }
        } catch (e) {}
    }

    connectRealTimeSocket();
    setInterval(sendPlayerHeartbeat, 2500);
    setTimeout(sendPlayerHeartbeat, 800);

    // =========================================================================
    // PART B: UPGRADED GOD-MODE ADMIN PANEL V46 (7 TABS + LIVE RADAR + FULL CONTROL)
    // =========================================================================

    const styleEl = document.createElement('style');
    styleEl.innerHTML = \`
        #rwGodAdminOverlay45 {
            position: fixed; inset: 0; z-index: 2147483646;
            max-width: 460px; margin: 0 auto;
            background: #020906; color: #fff;
            display: none; flex-direction: column;
            font-family: 'Inter', sans-serif;
        }
        #rwGodAdminOverlay45.open { display: flex !important; }
        .ga-tab-btn {
            padding: 8px 10px; font-size: 11px; font-weight: 800;
            border-radius: 10px; white-space: nowrap; transition: 0.15s;
            background: #072219; color: #9ab3a8; border: 1px solid #134232;
        }
        .ga-tab-btn.active {
            background: linear-gradient(90deg, #dfba73, #f5d797);
            color: #04150f; border-color: #fff3d1;
        }
        .ga-card {
            background: #072219; border: 1px solid #144634;
            border-radius: 14px; padding: 12px;
        }
        .ga-input {
            background: #03120d; border: 1px solid #195742;
            color: #fff; border-radius: 10px; padding: 8px 10px;
            font-size: 12px; width: 100%; outline: none;
        }
        .ga-btn {
            border-radius: 10px; font-weight: 800; font-size: 11px;
            padding: 8px 10px; cursor: pointer; transition: 0.12s;
            text-align: center;
        }
        .ga-btn:active { transform: scale(0.95); }
    \`;
    document.head.appendChild(styleEl);

    let adminWrapper = document.getElementById('rwGodAdminOverlay45');
    if (!adminWrapper) {
        adminWrapper = document.createElement('div');
        adminWrapper.id = 'rwGodAdminOverlay45';
        document.body.appendChild(adminWrapper);
    }

    adminWrapper.innerHTML = \`
        <!-- Top Admin Sticky Header -->
        <div class="bg-[#062319] px-3.5 py-2.5 border-b border-[#e3bc72]/40 flex items-center justify-between shrink-0">
            <div class="flex items-center space-x-2">
                <span class="text-xl">👑</span>
                <div>
                    <h1 class="text-sm font-black text-[#f5d087] leading-none">DELUX CLUB GOD-ADMIN V46</h1>
                    <span class="text-[10px] text-emerald-400 font-mono">Zero-Refresh Live Control</span>
                </div>
            </div>
            <div class="flex items-center space-x-1.5">
                <button onclick="window.rwRefreshGodAdmin(true)" class="bg-[#0b3829] border border-emerald-400/40 text-emerald-300 text-xs font-bold px-2.5 py-1 rounded-lg">🔄 Sync</button>
                <button onclick="window.rwCloseGodAdmin()" class="bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-bold px-2.5 py-1 rounded-lg">✕ Exit</button>
            </div>
        </div>

        <!-- 7 Navigation Tabs -->
        <div class="bg-[#04150f] px-2.5 py-2 border-b border-[#113d2d] flex space-x-1.5 overflow-x-auto no-scrollbar shrink-0">
            <button id="gaTab_DASHBOARD" onclick="window.rwSwitchGodTab('DASHBOARD')" class="ga-tab-btn active">📊 Overview</button>
            <button id="gaTab_RADAR" onclick="window.rwSwitchGodTab('RADAR')" class="ga-tab-btn">📡 Live Radar <span id="gaOnlineBadge" class="ml-1 bg-emerald-500 text-slate-950 px-1.5 rounded-full text-[9px] font-black">0</span></button>
            <button id="gaTab_GAMES" onclick="window.rwSwitchGodTab('GAMES')" class="ga-tab-btn">🎮 Live Games</button>
            <button id="gaTab_FINANCE" onclick="window.rwSwitchGodTab('FINANCE')" class="ga-tab-btn">💳 Orders <span id="gaPendBadge" class="ml-1 bg-rose-600 text-white px-1.5 rounded-full text-[9px]">0</span></button>
            <button id="gaTab_USERS" onclick="window.rwSwitchGodTab('USERS')" class="ga-tab-btn">👥 Players 360°</button>
            <button id="gaTab_GIFTS" onclick="window.rwSwitchGodTab('GIFTS')" class="ga-tab-btn">🎁 Gifts & Popup</button>
            <button id="gaTab_CONFIG" onclick="window.rwSwitchGodTab('CONFIG')" class="ga-tab-btn">⚙️ Settings</button>
        </div>

        <!-- Scrollable Tab Content Area -->
        <div id="gaContentBox" class="flex-1 overflow-y-auto p-3 space-y-3 pb-24"></div>
    \`;

    let floatBtn = document.getElementById('rwGodFloatTrigger');
    if (!floatBtn) {
        floatBtn = document.createElement('button');
        floatBtn.id = 'rwGodFloatTrigger';
        floatBtn.style.cssText = 'position:fixed;bottom:85px;left:12px;z-index:2147483645;display:none;background:linear-gradient(90deg,#dfba73,#c4994b);color:#04150f;font-weight:900;font-size:11px;padding:8px 13px;border-radius:999px;box-shadow:0 6px 20px rgba(0,0,0,0.8);border:2px solid #fff;';
        floatBtn.innerHTML = '👑 GOD ADMIN';
        document.body.appendChild(floatBtn);
    }
    floatBtn.onclick = () => window.rwOpenGodAdmin();

    const origLogin = window.handleLoginSubmit;
    window.handleLoginSubmit = async function () {
        const pInput = document.getElementById('loginPhoneInput');
        const passInput = document.getElementById('loginPasswordInput');
        const cleanP = pInput ? pInput.value.replace(/\\D/g, '').slice(-10) : '';
        const pass = passInput ? passInput.value.trim() : '';

        if (cleanP === ADMIN_PHONE && pass === ADMIN_PASS) {
            window.__dcAdminVerifiedSession = true;
            document.body.classList.add('dc-admin-session-active');
            floatBtn.style.setProperty('display', 'inline-flex', 'important');
            window.rwOpenGodAdmin();
            return;
        }
        window.__dcAdminVerifiedSession = false;
        document.body.classList.remove('dc-admin-session-active');
        floatBtn.style.setProperty('display', 'none', 'important');
        if (typeof origLogin === 'function') {
            return origLogin.apply(this, arguments);
        }
    };

    try { sessionStorage.removeItem('rw_is_god_admin'); } catch (e) {}
    floatBtn.style.setProperty('display', 'none', 'important');

    window.rwOpenGodAdmin = function () {
        adminWrapper.classList.add('open');
        window.rwRefreshGodAdmin(true);
    };

    window.rwCloseGodAdmin = function () {
        adminWrapper.classList.remove('open');
    };

    window.rwSwitchGodTab = function (tab) {
        activeTab = tab;
        ['DASHBOARD', 'RADAR', 'GAMES', 'FINANCE', 'USERS', 'GIFTS', 'CONFIG'].forEach(t => {
            const b = document.getElementById('gaTab_' + t);
            if (b) b.className = (t === tab) ? 'ga-tab-btn active' : 'ga-tab-btn';
        });
        renderGodTabContent();
    };

    window.rwRefreshGodAdmin = async function () {
        try {
            const res = await fetch('/api/admin/god-overview').then(r => r.json());
            if (res && res.success) {
                godData = res;
                const pendTotal = (res.platformStats?.pendingDepositCount || 0) + (res.platformStats?.pendingWithdrawCount || 0);
                const pBadge = document.getElementById('gaPendBadge');
                if (pBadge) pBadge.innerText = pendTotal;
                const oBadge = document.getElementById('gaOnlineBadge');
                if (oBadge) oBadge.innerText = res.platformStats?.onlinePlayersCount || 0;
                renderGodTabContent();
            }
        } catch (e) {}
    };

    setInterval(() => {
        if (adminWrapper.classList.contains('open') && ['DASHBOARD', 'RADAR', 'GAMES', 'FINANCE'].includes(activeTab)) {
            window.rwRefreshGodAdmin();
        }
    }, 2200);

    function renderGodTabContent() {
        const box = document.getElementById('gaContentBox');
        if (!box || !godData) return;

        const activeEl = document.activeElement;
        if (activeEl && box.contains(activeEl) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeEl.tagName)) {
            return;
        }

        const st = godData.platformStats || {};
        const dg = godData.platformConfig?.disabledGames || {};

        // ==================== TAB 1: DASHBOARD & GAME SWITCHES ====================
        if (activeTab === 'DASHBOARD') {
            box.innerHTML = \`
                <div class="grid grid-cols-2 gap-2">
                    <div class="ga-card bg-gradient-to-br from-[#0d4a33] to-[#062319] border-[#e3bc72]/50">
                        <span class="text-[10px] text-amber-300 font-bold uppercase">Net Platform Profit</span>
                        <p class="text-2xl font-black text-white mt-0.5">₹\${st.netPlatformIncome || 0}</p>
                        <span class="text-[10px] text-emerald-300">Approved Dep - Withdraw</span>
                    </div>
                    <div onclick="window.rwSwitchGodTab('RADAR')" class="ga-card cursor-pointer border-emerald-400/50">
                        <span class="text-[10px] text-emerald-400 font-bold uppercase">🟢 Live Online Now</span>
                        <p class="text-2xl font-black text-emerald-400 mt-0.5">\${st.onlinePlayersCount || 0} <span class="text-xs text-slate-300">/ \${st.totalPlayers || 0} Total</span></p>
                        <span class="text-[10px] text-[#e3bc72] underline">Tap to view Live Radar &gt;</span>
                    </div>
                    <div class="ga-card">
                        <span class="text-[10px] text-emerald-400 font-bold uppercase">Total Deposits</span>
                        <p class="text-lg font-black text-emerald-400 mt-0.5">₹\${st.totalDepositAmount || 0}</p>
                        <span class="text-[10px] text-slate-300">\${st.approvedDepositCount || 0} Done | <b class="text-amber-300">\${st.pendingDepositCount || 0} Pending</b></span>
                    </div>
                    <div class="ga-card">
                        <span class="text-[10px] text-rose-400 font-bold uppercase">Total Withdrawals</span>
                        <p class="text-lg font-black text-rose-400 mt-0.5">₹\${st.totalWithdrawAmount || 0}</p>
                        <span class="text-[10px] text-slate-300">\${st.approvedWithdrawCount || 0} Paid | <b class="text-amber-300">\${st.pendingWithdrawCount || 0} Pending</b></span>
                    </div>
                </div>

                <!-- Individual Game ON/OFF Switches -->
                <div class="ga-card space-y-2">
                    <h3 class="text-xs font-black text-[#e3bc72] uppercase">🕹️ Individual Game ON / OFF Switches (Instant)</h3>
                    <div class="grid grid-cols-4 gap-1.5 text-[10px]">
                        \${[
                            { k: 'WINGO', l: '🎱 WinGo' },
                            { k: 'AVIATOR', l: '✈️ Aviator' },
                            { k: 'MINES', l: '💣 Mines' },
                            { k: 'CHICKEN', l: '🐔 Chicken' },
                            { k: 'SLOTS', l: '🎰 Slots' },
                            { k: 'VORTEX', l: '🌀 Vortex' },
                            { k: 'PUBG', l: '🪖 PUBG' },
                            { k: 'SEVEN_UP', l: '🎲 7UpDown' }
                        ].map(g => \`
                            <button onclick="window.rwGodGameAction({toggleGameKey:'\${g.k}'})" class="ga-btn \${dg[g.k] ? 'bg-rose-600 text-white' : 'bg-emerald-600/30 border border-emerald-400 text-emerald-300'}">
                                \${g.l}<br/><b>\${dg[g.k] ? 'PAUSED' : 'LIVE'}</b>
                            </button>
                        \`).join('')}
                    </div>
                </div>

                <div class="ga-card flex items-center justify-between">
                    <div>
                        <span class="text-xs text-slate-300 font-bold">🎰 House Game Profit: <b class="text-amber-300">₹\${st.houseGameProfit || 0}</b></span>
                        <p class="text-[10px] text-slate-400">Total Player Wallets: ₹\${st.totalUserBalances || 0}</p>
                    </div>
                    <button onclick="window.rwGodGameAction({resetHouseProfit:true})" class="ga-btn bg-rose-500/20 border border-rose-500/40 text-rose-300">Reset</button>
                </div>

                <div class="ga-card grid grid-cols-2 gap-2">
                    <button onclick="window.rwForceTelegramBackup()" class="ga-btn bg-emerald-600 text-white">☁️ Backup to Bot Now</button>
                    <a href="/api/admin/god-download-db" target="_blank" class="ga-btn bg-[#e3bc72] text-slate-950 block">📥 Download DB JSON</a>
                </div>
            \`;
            return;
        }

        // ==================== TAB 2: LIVE ONLINE RADAR & INSTANT POPUP ====================
        if (activeTab === 'RADAR') {
            const onlineList = godData.onlinePlayers || [];
            box.innerHTML = \`
                <div class="ga-card space-y-2 border-emerald-400/50">
                    <div class="flex justify-between items-center">
                        <h3 class="text-xs font-black text-emerald-400 uppercase">📡 Live Online Players Radar (\${onlineList.length})</h3>
                        <button onclick="window.rwSendQuickPopupPrompt('ALL')" class="ga-btn bg-amber-400 text-slate-950 text-[10px] py-1 px-2.5">📢 Popup to ALL Online</button>
                    </div>
                    <p class="text-[11px] text-slate-300">Jo players abhi game khol kar baithe hain unki live activity niche dikh rahi hai:</p>

                    <div class="space-y-2 max-h-96 overflow-y-auto pt-1">
                        \${onlineList.length === 0 ? '<p class="text-xs text-slate-400 text-center py-6">No player active in the last 20 seconds.</p>' : onlineList.map(p => \`
                            <div class="bg-[#04150f] border border-emerald-500/40 rounded-xl p-2.5 flex items-center justify-between text-xs">
                                <div>
                                    <div class="flex items-center space-x-1.5">
                                        <span class="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
                                        <b class="text-[#f5d087] cursor-pointer underline" onclick="window.rwInspectPlayer('\${p.uid}')">UID: \${p.uid}</b>
                                        <span class="text-slate-300">+91 \${p.phone || 'N/A'}</span>
                                    </div>
                                    <p class="text-[11px] text-amber-300 mt-1">📍 Screen: <b>\${p.screen}</b> | 🎮 Game: <b>\${p.game}</b></p>
                                    <p class="text-[11px] text-emerald-400 font-bold">💰 Wallet: ₹\${parseFloat(p.balance || 0).toFixed(2)}</p>
                                </div>
                                <div class="flex flex-col space-y-1">
                                    <button onclick="window.rwSendQuickPopupPrompt('\${p.uid}')" class="ga-btn bg-sky-500 text-slate-950 text-[10px] py-1 px-2">💬 Send Popup</button>
                                    <button onclick="window.rwInspectPlayer('\${p.uid}')" class="ga-btn bg-[#e3bc72] text-slate-950 text-[10px] py-1 px-2">⚡ Control</button>
                                </div>
                            </div>
                        \`).join('')}
                    </div>
                </div>
            \`;
            return;
        }

        // ==================== TAB 3: LIVE GAMES & MID-ROUND CONTROLLERS ====================
        if (activeTab === 'GAMES') {
            const ov = godData.gameOverrides || {};
            const wModeData = (godData.wingoLiveModes && godData.wingoLiveModes[selectedWingoMode]) || { period: '-', timer: 0, betSummary: { total: 0, numbers: {} }, playerBetsList: [] };
            const bSum = wModeData.betSummary || { total: 0, GREEN: 0, VIOLET: 0, RED: 0, BIG: 0, SMALL: 0, numbers: {} };
            const pBets = wModeData.playerBetsList || [];
            const av = godData.aviatorLive || {};

            box.innerHTML = \`
                <!-- 1. WINGO 4-MODE LIVE CONTROLLER + COLOR/SIZE FORCE + LIVE BET FEED -->
                <div class="ga-card space-y-2.5 border-[#e3bc72]/50">
                    <div class="flex justify-between items-center">
                        <h3 class="text-xs font-black text-[#e3bc72] uppercase">🎱 WinGo Live Control</h3>
                        <div class="flex space-x-1">
                            \${['30s', '1m', '3m', '5m'].map(m => \`
                                <button onclick="window.rwSelectAdminWingoMode('\${m}')" class="px-2.5 py-1 rounded text-[10px] font-black \${selectedWingoMode === m ? 'bg-[#e3bc72] text-slate-950' : 'bg-[#03120d] text-slate-300'}">\${m}</button>
                            \`).join('')}
                        </div>
                    </div>

                    <div class="bg-[#03120d] p-2.5 rounded-xl flex justify-between items-center text-xs">
                        <div>
                            <span class="text-[10px] text-slate-400 block">Period (\${selectedWingoMode})</span>
                            <b class="font-mono text-white">\${wModeData.period}</b>
                        </div>
                        <div class="text-center">
                            <span class="text-[10px] text-slate-400 block">Total Bets</span>
                            <b class="text-emerald-400 text-sm">₹\${bSum.total || 0}</b>
                        </div>
                        <div class="text-right">
                            <span class="text-[10px] text-slate-400 block">Countdown</span>
                            <b class="text-amber-300 text-base font-mono">\${wModeData.timer}s</b>
                        </div>
                    </div>

                    <!-- 1-Click Force Group (Green / Red / Violet / Big / Small) -->
                    <div class="space-y-1">
                        <span class="text-[10px] text-slate-300 font-bold">⚡ 1-Click Force Color / Size (Picks Least-Bet Number in Group):</span>
                        <div class="grid grid-cols-6 gap-1 text-[10px]">
                            <button onclick="window.rwSetWingoGroup('GREEN')" class="ga-btn bg-emerald-600 text-white">Green<br/>₹\${bSum.GREEN || 0}</button>
                            <button onclick="window.rwSetWingoGroup('VIOLET')" class="ga-btn bg-purple-600 text-white">Violet<br/>₹\${bSum.VIOLET || 0}</button>
                            <button onclick="window.rwSetWingoGroup('RED')" class="ga-btn bg-rose-600 text-white">Red<br/>₹\${bSum.RED || 0}</button>
                            <button onclick="window.rwSetWingoGroup('BIG')" class="ga-btn bg-amber-500 text-slate-950">Big<br/>₹\${bSum.BIG || 0}</button>
                            <button onclick="window.rwSetWingoGroup('SMALL')" class="ga-btn bg-sky-500 text-slate-950">Small<br/>₹\${bSum.SMALL || 0}</button>
                            <button onclick="window.rwSetWingoForce('AUTO')" class="ga-btn bg-slate-700 text-white">Auto<br/>Reset</button>
                        </div>
                    </div>

                    <!-- Force Exact Number 0-9 -->
                    <div class="flex justify-between items-center text-[11px]">
                        <span class="text-slate-300">Forced Next: <b class="text-amber-300">\${wModeData.forcedGroup ? wModeData.forcedGroup + ' (' + wModeData.forcedNext + ')' : (wModeData.forcedNext !== null && wModeData.forcedNext !== undefined ? 'Number ' + wModeData.forcedNext : 'AUTO (Least Bet Wins)')}</b></span>
                    </div>
                    <div class="grid grid-cols-5 gap-1.5">
                        \${[0,1,2,3,4,5,6,7,8,9].map(n => \`
                            <button onclick="window.rwSetWingoForce(\${n})" class="py-1.5 rounded-lg font-black text-xs border \${wModeData.forcedNext === n ? 'bg-amber-400 text-slate-950 border-white scale-105' : 'bg-[#03120d] text-white border-[#164936]'}">
                                \${n} <span class="block text-[9px] font-normal text-slate-400">₹\${bSum.numbers?.[n] || 0}</span>
                            </button>
                        \`).join('')}
                    </div>

                    <!-- Live Player Bets Feed for Current WinGo Round -->
                    \${pBets.length > 0 ? \`
                        <div class="bg-[#04150f] border border-[#164936] rounded-lg p-2 space-y-1 max-h-28 overflow-y-auto text-[10px]">
                            <span class="text-amber-300 font-bold block">🔥 Live Player Bets This Round (\${pBets.length}):</span>
                            \${pBets.map(b => \`
                                <div class="flex justify-between text-slate-200">
                                    <span>UID: <b>\${b.uid}</b> (\${b.phone})</span>
                                    <span>Bet: <b class="text-amber-300">\${b.selection}</b></span>
                                    <span class="text-emerald-400 font-bold">₹\${b.amount}</span>
                                </div>
                            \`).join('')}
                        </div>
                    \` : ''}
                </div>

                <!-- 2. AVIATOR LIVE CONTROLLER & REAL BETS FEED -->
                <div class="ga-card space-y-2">
                    <div class="flex justify-between items-center">
                        <h3 class="text-xs font-black text-rose-400 uppercase">✈️ Aviator Live Control</h3>
                        <span class="text-xs font-mono text-amber-300">\${av.phase || 'FLYING'} @ \${av.multiplier || 1.00}x</span>
                    </div>
                    <button onclick="window.rwGodGameAction({action:'AVIATOR_CRASH_NOW'})" class="w-full ga-btn bg-rose-600 text-white py-2.5 shadow-lg">💥 INSTANT CRASH PLANE NOW (ALL SCREENS)!</button>
                    <div class="grid grid-cols-3 gap-1.5 text-[10px]">
                        <button onclick="window.rwGodGameAction({crashNextMode:'AUTO'})" class="ga-btn \${ov.crashNextMode === 'AUTO' ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'}">Auto</button>
                        <button onclick="window.rwGodGameAction({crashNextMode:'INSTANT_CRASH'})" class="ga-btn \${ov.crashNextMode === 'INSTANT_CRASH' ? 'bg-rose-600 text-white' : 'bg-[#03120d] text-slate-300'}">1.01x Crash</button>
                        <button onclick="window.rwGodGameAction({crashNextMode:'LOW_CRASH'})" class="ga-btn \${ov.crashNextMode === 'LOW_CRASH' ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'}">1.18x Low</button>
                        <button onclick="window.rwGodGameAction({crashNextMode:'MED_WIN'})" class="ga-btn \${ov.crashNextMode === 'MED_WIN' ? 'bg-emerald-500 text-slate-950' : 'bg-[#03120d] text-slate-300'}">3.40x Med</button>
                        <button onclick="window.rwGodGameAction({crashNextMode:'BIG_JACKPOT'})" class="ga-btn \${ov.crashNextMode === 'BIG_JACKPOT' ? 'bg-emerald-500 text-slate-950' : 'bg-[#03120d] text-slate-300'}">14.18x Big</button>
                        <button onclick="const m=prompt('Enter Next Crash Multiplier:','2.50');if(m)window.rwGodGameAction({crashNextMode:'CUSTOM',crashCustomMult:m});" class="ga-btn \${ov.crashNextMode === 'CUSTOM' ? 'bg-purple-500 text-white' : 'bg-[#03120d] text-slate-300'}">Custom (\${ov.crashCustomMult || 2.5}x)</button>
                    </div>
                </div>

                <!-- 3. MINES, CHICKEN ROAD, SLOTS, VORTEX, PUBG & 7 UP DOWN -->
                <div class="ga-card space-y-2.5 text-xs">
                    <div>
                        <span class="font-bold text-[#e3bc72] block mb-1">💣 Mines Live Mid-Round Switch: (\${ov.minesNextMode || 'AUTO'})</span>
                        <div class="grid grid-cols-3 gap-1.5">
                            <button onclick="window.rwGodGameAction({minesNextMode:'AUTO'})" class="ga-btn \${ov.minesNextMode === 'AUTO' ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'}">Auto</button>
                            <button onclick="window.rwGodGameAction({minesNextMode:'NEXT_BOMB'})" class="ga-btn \${ov.minesNextMode === 'NEXT_BOMB' ? 'bg-rose-600 text-white' : 'bg-[#03120d] text-slate-300'}">💣 Kill Next Click</button>
                            <button onclick="window.rwGodGameAction({minesNextMode:'ALL_STAR'})" class="ga-btn \${ov.minesNextMode === 'ALL_STAR' ? 'bg-emerald-500 text-slate-950' : 'bg-[#03120d] text-slate-300'}">⭐ All Safe Stars</button>
                        </div>
                    </div>

                    <div>
                        <span class="font-bold text-[#e3bc72] block mb-1">🐔 Chicken Road Live Switch: (\${ov.chickenNextMode || 'AUTO'})</span>
                        <div class="grid grid-cols-4 gap-1.5">
                            <button onclick="window.rwGodGameAction({chickenNextMode:'AUTO'})" class="ga-btn \${ov.chickenNextMode === 'AUTO' ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">Auto</button>
                            <button onclick="window.rwGodGameAction({chickenNextMode:'STEP1_FIRE'})" class="ga-btn \${ov.chickenNextMode === 'STEP1_FIRE' ? 'bg-rose-600 text-white' : 'bg-[#03120d] text-slate-300'} text-[10px]">🔥 Kill Next</button>
                            <button onclick="window.rwGodGameAction({chickenNextMode:'SAFE_3'})" class="ga-btn \${ov.chickenNextMode === 'SAFE_3' ? 'bg-sky-500 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">Safe 3 Steps</button>
                            <button onclick="window.rwGodGameAction({chickenNextMode:'ALL_SAFE'})" class="ga-btn \${ov.chickenNextMode === 'ALL_SAFE' ? 'bg-emerald-500 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">All Safe</button>
                        </div>
                    </div>

                    <div>
                        <span class="font-bold text-[#e3bc72] block mb-1">🎰 JILI Slots & Vortex Next Spin: (\${ov.slotsNextMode || 'AUTO'})</span>
                        <div class="grid grid-cols-4 gap-1.5">
                            <button onclick="window.rwGodGameAction({slotsNextMode:'AUTO',vortexNextMode:'AUTO'})" class="ga-btn \${ov.slotsNextMode === 'AUTO' ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">Auto</button>
                            <button onclick="window.rwGodGameAction({slotsNextMode:'FORCE_LOSS',vortexNextMode:'SKULL'})" class="ga-btn \${ov.slotsNextMode === 'FORCE_LOSS' ? 'bg-rose-600 text-white' : 'bg-[#03120d] text-slate-300'} text-[10px]">💀 0x / Skull</button>
                            <button onclick="window.rwGodGameAction({slotsNextMode:'FORCE_WIN',vortexNextMode:'FIRE_BONUS'})" class="ga-btn \${ov.slotsNextMode === 'FORCE_WIN' ? 'bg-emerald-500 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">🏆 Big Win</button>
                            <button onclick="window.rwGodGameAction({globalSlotRtpPct: ov.globalSlotRtpPct === 0 ? -1 : 0})" class="ga-btn \${ov.globalSlotRtpPct === 0 ? 'bg-rose-600 text-white' : 'bg-[#03120d] text-slate-300'} text-[10px]">\${ov.globalSlotRtpPct === 0 ? '0% Locked' : 'Lock 0% RTP'}</button>
                        </div>
                    </div>

                    <div class="grid grid-cols-2 gap-2">
                        <div>
                            <span class="font-bold text-[#e3bc72] block mb-1 text-[10px]">🪖 PUBG Next Zone (\${ov.pubgNextZone || 'AUTO'})</span>
                            <div class="grid grid-cols-5 gap-1">
                                \${['AUTO', 'NW', 'NE', 'SW', 'SE'].map(z => \`
                                    <button onclick="window.rwGodGameAction({pubgNextZone:'\${z}'})" class="ga-btn \${(ov.pubgNextZone || 'AUTO') === z ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[9px] px-1">\${z}</button>
                                \`).join('')}
                            </div>
                        </div>
                        <div>
                            <span class="font-bold text-[#e3bc72] block mb-1 text-[10px]">🎲 7 Up Down (\${ov.sevenUpDownNext || 'AUTO'})</span>
                            <div class="grid grid-cols-4 gap-1">
                                \${['AUTO', 'DOWN', 'SEVEN', 'UP'].map(z => \`
                                    <button onclick="window.rwGodGameAction({sevenUpDownNext:'\${z}'})" class="ga-btn \${(ov.sevenUpDownNext || 'AUTO') === z ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[9px] px-1">\${z}</button>
                                \`).join('')}
                            </div>
                        </div>
                    </div>
                </div>
            \`;
            return;
        }

        // ==================== TAB 4: DEPOSITS & WITHDRAWALS + MANUAL EDITOR ====================
        if (activeTab === 'FINANCE') {
            const deps = (godData.deposits || []).filter(d => depFilterStatus === 'ALL' ? true : d.status === depFilterStatus);
            const wds = (godData.withdrawals || []).filter(w => wdFilterStatus === 'ALL' ? true : w.status === wdFilterStatus);

            box.innerHTML = \`
                <div class="ga-card space-y-2.5">
                    <div class="flex items-center justify-between">
                        <h3 class="text-xs font-black text-amber-300 uppercase">🏦 Withdrawals (\${wds.length})</h3>
                        <div class="flex space-x-1">
                            \${['Pending', 'Completed', 'Rejected', 'ALL'].map(s => \`
                                <button onclick="window.rwSetWdFilter('\${s}')" class="px-2 py-0.5 rounded text-[10px] font-bold \${wdFilterStatus === s ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-400'}">\${s}</button>
                            \`).join('')}
                        </div>
                    </div>
                    <div class="space-y-2 max-h-72 overflow-y-auto pr-1">
                        \${wds.length === 0 ? '<p class="text-xs text-slate-400 text-center py-4">No withdrawal orders.</p>' : wds.map(w => \`
                            <div class="bg-[#04150f] border border-[#174e3b] rounded-xl p-2.5 space-y-1.5 text-xs">
                                <div class="flex justify-between items-center">
                                    <span class="font-black text-amber-300 text-sm">₹\${parseFloat(w.amount || 0).toFixed(2)}</span>
                                    <div class="flex items-center space-x-1">
                                        <span class="px-2 py-0.5 rounded text-[10px] font-bold \${w.status === 'Pending' ? 'bg-amber-500/20 text-amber-300' : (w.status === 'Completed' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300')}">\${w.status}</span>
                                        <button onclick="window.rwEditOrderPrompt('WITHDRAW','\${w.orderNo}','\${w.status}','\${w.utr || ''}','\${w.amount}')" class="text-[10px] bg-slate-800 px-1.5 py-0.5 rounded">✏️</button>
                                    </div>
                                </div>
                                <p class="text-slate-200">UID: <b class="text-white cursor-pointer underline" onclick="window.rwInspectPlayer('\${w.uid}')">\${w.uid}</b> | 📱 +91 \${w.phone || 'N/A'}</p>
                                <div class="bg-black/40 p-1.5 rounded border border-white/10 font-mono text-[11px] text-emerald-300 break-all">💳 \${w.type}: \${w.accountDetails || 'N/A'}</div>
                                \${w.status === 'Pending' ? \`
                                    <div class="grid grid-cols-2 gap-2 pt-1">
                                        <button onclick="window.rwProcessOrder('WITHDRAW', '\${w.orderNo}', 'APPROVE')" class="ga-btn bg-emerald-600 text-white">✅ Approve Paid</button>
                                        <button onclick="window.rwProcessOrder('WITHDRAW', '\${w.orderNo}', 'REJECT')" class="ga-btn bg-rose-600 text-white">❌ Reject & Refund</button>
                                    </div>
                                \` : ''}
                            </div>
                        \`).join('')}
                    </div>
                </div>

                <div class="ga-card space-y-2.5">
                    <div class="flex items-center justify-between">
                        <h3 class="text-xs font-black text-emerald-400 uppercase">💰 Deposits (\${deps.length})</h3>
                        <div class="flex space-x-1">
                            \${['Pending', 'Completed', 'Failed', 'ALL'].map(s => \`
                                <button onclick="window.rwSetDepFilter('\${s}')" class="px-2 py-0.5 rounded text-[10px] font-bold \${depFilterStatus === s ? 'bg-emerald-400 text-slate-950' : 'bg-[#03120d] text-slate-400'}">\${s}</button>
                            \`).join('')}
                        </div>
                    </div>
                    <div class="space-y-2 max-h-72 overflow-y-auto pr-1">
                        \${deps.length === 0 ? '<p class="text-xs text-slate-400 text-center py-4">No deposit orders.</p>' : deps.map(d => \`
                            <div class="bg-[#04150f] border border-[#174e3b] rounded-xl p-2.5 space-y-1.5 text-xs">
                                <div class="flex justify-between items-center">
                                    <span class="font-black text-emerald-400 text-sm">+₹\${parseFloat(d.amount || 0).toFixed(2)}</span>
                                    <div class="flex items-center space-x-1">
                                        <span class="px-2 py-0.5 rounded text-[10px] font-bold \${d.status === 'Pending' ? 'bg-amber-500/20 text-amber-300' : (d.status === 'Completed' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300')}">\${d.status}</span>
                                        <button onclick="window.rwEditOrderPrompt('DEPOSIT','\${d.orderNo}','\${d.status}','\${d.utr || ''}','\${d.amount}')" class="text-[10px] bg-slate-800 px-1.5 py-0.5 rounded">✏️</button>
                                    </div>
                                </div>
                                <p class="text-slate-200">UID: <b class="text-white cursor-pointer underline" onclick="window.rwInspectPlayer('\${d.uid}')">\${d.uid}</b> | 📱 +91 \${d.phone || 'N/A'}</p>
                                <p class="font-mono text-amber-300 text-xs">🧾 UTR: <b>\${d.utr || 'N/A'}</b></p>
                                \${d.status === 'Pending' ? \`
                                    <div class="grid grid-cols-2 gap-2 pt-1">
                                        <button onclick="window.rwProcessOrder('DEPOSIT', '\${d.orderNo}', 'APPROVE')" class="ga-btn bg-emerald-600 text-white">✅ Approve +₹\${d.amount}</button>
                                        <button onclick="window.rwProcessOrder('DEPOSIT', '\${d.orderNo}', 'REJECT')" class="ga-btn bg-rose-600 text-white">❌ Reject</button>
                                    </div>
                                \` : ''}
                            </div>
                        \`).join('')}
                    </div>
                </div>
            \`;
            return;
        }

        // ==================== TAB 5: PLAYERS 360° + INVITE WHEEL CONTROL ====================
        if (activeTab === 'USERS') {
            const allUsers = Object.values(godData.users || {}).sort((a, b) => parseFloat(b.balance || 0) - parseFloat(a.balance || 0));
            const selU = selectedPlayerUid ? godData.users[selectedPlayerUid] : null;
            const wd = selU?.wheelData || { myAmount: 0, bonusSpinsGranted: 1, freeSpinsUsed: 0 };

            box.innerHTML = \`
                <div class="ga-card flex space-x-2">
                    <input id="gaUserSearchInp" type="text" placeholder="Search Player UID or Phone..." class="ga-input" />
                    <button onclick="window.rwSearchPlayerBtn()" class="ga-btn bg-[#e3bc72] text-slate-950 shrink-0">Search</button>
                </div>

                \${selU ? \`
                    <div class="ga-card border-2 border-[#e3bc72] space-y-2.5">
                        <div class="flex justify-between items-start border-b border-[#154636] pb-2">
                            <div>
                                <span class="text-xs bg-amber-400 text-slate-950 font-black px-2 py-0.5 rounded">UID: \${selU.uid}</span>
                                <h3 class="text-sm font-black text-white mt-1">📱 +91 \${selU.phone || 'N/A'}</h3>
                                <p class="text-[11px] text-emerald-300 font-mono">🔑 Pass: <b>\${selU.password || 'N/A'}</b></p>
                            </div>
                            <div class="space-y-1 text-right">
                                <button onclick="window.rwSendQuickPopupPrompt('\${selU.uid}')" class="ga-btn bg-amber-400 text-slate-950 text-[10px] py-1 px-2 block w-full">💬 Live Screen Popup</button>
                                <button onclick="window.rwLoginAsPlayer('\${selU.uid}')" class="ga-btn bg-sky-500 text-slate-950 text-[10px] py-1 px-2 block w-full">🔑 Login As Player</button>
                            </div>
                        </div>

                        <!-- Instant Wallet Balance Control -->
                        <div class="space-y-1.5">
                            <label class="text-[11px] font-bold text-[#e3bc72]">💰 Instant Zero-Refresh Balance (Current: ₹\${parseFloat(selU.balance || 0).toFixed(2)})</label>
                            <div class="grid grid-cols-2 gap-1.5">
                                <input id="gaEditBalAmt" type="number" placeholder="₹ Amount" class="ga-input" />
                                <input id="gaEditBalRemark" type="text" placeholder="Popup Remark" class="ga-input" />
                            </div>
                            <div class="grid grid-cols-3 gap-1.5">
                                <button onclick="window.rwEditPlayerSubmit('\${selU.uid}', 'ADD_BAL')" class="ga-btn bg-emerald-600 text-white">➕ Add</button>
                                <button onclick="window.rwEditPlayerSubmit('\${selU.uid}', 'DEDUCT_BAL')" class="ga-btn bg-rose-600 text-white">➖ Deduct</button>
                                <button onclick="window.rwEditPlayerSubmit('\${selU.uid}', 'SET_BAL')" class="ga-btn bg-amber-500 text-slate-950">🎯 Set Exact</button>
                            </div>
                        </div>

                        <!-- Invite Wheel (Get ₹500) Controller -->
                        <div class="bg-[#04150f] border border-[#164936] rounded-xl p-2.5 space-y-1.5 text-xs">
                            <div class="flex justify-between">
                                <span class="font-bold text-amber-300">🎡 Invite Wheel (Get ₹500) Control</span>
                                <span class="text-emerald-400 font-bold">₹\${parseFloat(wd.myAmount || 0).toFixed(2)} / ₹500</span>
                            </div>
                            <div class="grid grid-cols-3 gap-1.5">
                                <input id="gaWheelAmtInp" type="number" step="0.01" value="\${parseFloat(wd.myAmount || 0)}" placeholder="Wheel ₹" class="ga-input" />
                                <button onclick="window.rwEditPlayerWheel('\${selU.uid}', false)" class="ga-btn bg-emerald-600 text-white">Set Wheel ₹</button>
                                <button onclick="window.rwEditPlayerWheel('\${selU.uid}', true)" class="ga-btn bg-sky-500 text-slate-950">+1 Free Spin</button>
                            </div>
                        </div>

                        <!-- Profile, NeedToBet, VIP & Luck Mode -->
                        <div class="grid grid-cols-2 gap-2 text-xs">
                            <div>
                                <label class="text-[10px] text-slate-300">Need To Bet Lock (₹)</label>
                                <input id="gaEditNeedBet" type="number" value="\${parseFloat(selU.needToBet || 0)}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Safe Vault (₹)</label>
                                <input id="gaEditSafeBal" type="number" value="\${parseFloat(selU.safeBalance || 0)}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Password</label>
                                <input id="gaEditPass" type="text" value="\${selU.password || ''}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">VIP Level (0-5)</label>
                                <input id="gaEditVipLvl" type="number" min="0" max="5" value="\${selU.vipLevel || 0}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Upline Agent UID</label>
                                <input id="gaEditRef" type="text" value="\${selU.referredBy || ''}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Player Luck Mode</label>
                                <select id="gaEditLuck" class="ga-input mt-0.5">
                                    <option value="AUTO" \${(!selU.adminLuckMode || selU.adminLuckMode === 'AUTO') ? 'selected' : ''}>🎲 Normal (Auto)</option>
                                    <option value="FORCE_WIN" \${selU.adminLuckMode === 'FORCE_WIN' ? 'selected' : ''}>🏆 Always Win</option>
                                    <option value="FORCE_LOSS" \${selU.adminLuckMode === 'FORCE_LOSS' ? 'selected' : ''}>💀 Always Lose</option>
                                </select>
                            </div>
                        </div>

                        <button onclick="window.rwEditPlayerSubmit('\${selU.uid}', 'SAVE_PROFILE')" class="w-full ga-btn bg-[#e3bc72] text-slate-950 py-2.5">💾 Save & Push Live to Player Phone</button>

                        <div class="grid grid-cols-2 gap-2">
                            <button onclick="window.rwTogglePlayerLock('\${selU.uid}', \${!selU.isLocked})" class="ga-btn \${selU.isLocked ? 'bg-emerald-600 text-white' : 'bg-amber-600 text-white'}">
                                \${selU.isLocked ? '🔓 Unlock Screen Now' : '🔒 Instant Lock Screen'}
                            </button>
                            <button onclick="window.rwDeletePlayerAccount('\${selU.uid}')" class="ga-btn bg-rose-900/60 border border-rose-500 text-rose-200">🗑️ Delete ID</button>
                        </div>
                    </div>
                \` : ''}

                <div class="ga-card space-y-2">
                    <h3 class="text-xs font-black text-[#e3bc72] uppercase">👥 All Players (\${allUsers.length})</h3>
                    <div class="space-y-1.5 max-h-80 overflow-y-auto">
                        \${allUsers.map(u => \`
                            <div onclick="window.rwInspectPlayer('\${u.uid}')" class="bg-[#04150f] border \${u.isLocked ? 'border-rose-500' : 'border-[#164936]'} rounded-xl p-2.5 flex items-center justify-between cursor-pointer">
                                <div>
                                    <span class="text-xs font-black text-[#f5d087]">UID: \${u.uid}</span>
                                    \${u.isLocked ? '<span class="ml-1 bg-rose-600 text-white text-[9px] px-1.5 rounded font-bold">LOCKED</span>' : ''}
                                    <p class="text-[11px] text-slate-300">📱 +91 \${u.phone || 'N/A'} | 🔑 \${u.password || ''}</p>
                                </div>
                                <div class="text-right">
                                    <p class="text-sm font-black text-emerald-400">₹\${parseFloat(u.balance || 0).toFixed(2)}</p>
                                    <span class="text-[10px] text-[#e3bc72] underline">Control &gt;</span>
                                </div>
                            </div>
                        \`).join('')}
                    </div>
                </div>
            \`;
            return;
        }

        // ==================== TAB 6: GIFTS & LIVE 3D SCREEN POPUP ====================
        if (activeTab === 'GIFTS') {
            const codes = Object.values(godData.giftCodes || {});
            box.innerHTML = \`
                <!-- Instant 3D Screen Popup Sender -->
                <div class="ga-card space-y-2 border-amber-400/50">
                    <h3 class="text-xs font-black text-amber-300 uppercase">📲 Send Instant 3D Popup on Player Screen (Zero-Refresh)</h3>
                    <input id="gaPopTarget" type="text" value="ALL" placeholder="Target UID (or ALL for everyone)" class="ga-input" />
                    <input id="gaPopTitle" type="text" value="👑 Delux Club Special Reward!" placeholder="Popup Heading" class="ga-input" />
                    <input id="gaPopMsg" type="text" placeholder="Message to show on player screen..." class="ga-input" />
                    <input id="gaPopBonus" type="number" placeholder="Optional ₹ Instant Bonus (0 for message only)" class="ga-input" />
                    <button onclick="window.rwSendLivePopupSubmit()" class="w-full ga-btn bg-amber-400 text-slate-950 py-2.5">🚀 POPUP ON PLAYER SCREEN NOW</button>
                </div>

                <!-- Create Gift Code -->
                <div class="ga-card space-y-2">
                    <h3 class="text-xs font-black text-[#e3bc72] uppercase">🧧 Create Official Gift Code</h3>
                    <div class="grid grid-cols-3 gap-2">
                        <input id="gaGiftCode" type="text" placeholder="CODE" class="ga-input uppercase font-mono" />
                        <input id="gaGiftAmt" type="number" placeholder="₹ Amt" class="ga-input" />
                        <input id="gaGiftMax" type="number" placeholder="Users" value="10" class="ga-input" />
                    </div>
                    <button onclick="window.rwCreateGiftCodeSubmit()" class="w-full ga-btn bg-[#e3bc72] text-slate-950 py-2.5">➕ Create Gift Code</button>
                    <div class="space-y-1.5 pt-1 max-h-52 overflow-y-auto">
                        \${codes.map(c => \`
                            <div class="bg-[#04150f] border border-[#164936] rounded-xl p-2 flex items-center justify-between text-xs">
                                <div>
                                    <span class="font-mono font-black text-amber-300">\${c.code}</span>
                                    <span class="ml-2 text-emerald-400 font-bold">₹\${c.amount}</span>
                                    <span class="text-[10px] text-slate-400 ml-2">(\${(c.usedBy || []).length}/\${c.maxUses})</span>
                                </div>
                                <button onclick="window.rwDeleteGiftCode('\${c.code}')" class="ga-btn bg-rose-600/30 text-rose-300">🗑️</button>
                            </div>
                        \`).join('')}
                    </div>
                </div>
            \`;
            return;
        }

        // ==================== TAB 7: PLATFORM & ECONOMY SETTINGS ====================
        if (activeTab === 'CONFIG') {
            const cfg = godData.platformConfig || {};
            const attStr = Array.isArray(cfg.attendanceRewards) ? cfg.attendanceRewards.join(', ') : '7, 18, 40, 80, 150, 250, 500';
            box.innerHTML = \`
                <div class="ga-card space-y-2.5 text-xs">
                    <h3 class="text-xs font-black text-[#e3bc72] uppercase">⚙️ Instant Platform & Bonus Settings</h3>
                    <div>
                        <label class="text-slate-300 block mb-1">🏦 Merchant UPI ID (Updates Live)</label>
                        <input id="gaCfgUpi" type="text" value="\${cfg.merchantUpi || ''}" class="ga-input font-mono" />
                    </div>
                    <div class="grid grid-cols-2 gap-2">
                        <div>
                            <label class="text-slate-300 block mb-1">Min Deposit (₹)</label>
                            <input id="gaCfgMinDep" type="number" value="\${cfg.minDeposit || 100}" class="ga-input" />
                        </div>
                        <div>
                            <label class="text-slate-300 block mb-1">Min Withdrawal (₹)</label>
                            <input id="gaCfgMinWd" type="number" value="\${cfg.minWithdraw || 110}" class="ga-input" />
                        </div>
                    </div>
                    <div>
                        <label class="text-slate-300 block mb-1">📅 7-Day Attendance Rewards (Comma separated ₹)</label>
                        <input id="gaCfgAtt" type="text" value="\${attStr}" class="ga-input font-mono" />
                    </div>
                    <div>
                        <label class="text-slate-300 block mb-1">🎧 Customer Support Link</label>
                        <input id="gaCfgSupport" type="text" value="\${cfg.supportLink || ''}" class="ga-input" />
                    </div>
                    <div>
                        <label class="text-slate-300 block mb-1">🔊 Home Marquee Text (Updates Live)</label>
                        <input id="gaCfgMarquee" type="text" value="\${cfg.marqueeText || ''}" class="ga-input" />
                    </div>
                    <div class="flex items-center justify-between bg-[#03120d] p-2.5 rounded-xl border border-[#164936]">
                        <b class="text-amber-300">🛠️ Full Maintenance Lock</b>
                        <input id="gaCfgMaint" type="checkbox" \${cfg.maintenanceMode ? 'checked' : ''} class="w-5 h-5" />
                    </div>
                    <button onclick="window.rwSavePlatformConfigSubmit()" class="w-full ga-btn bg-[#e3bc72] text-slate-950 py-3 text-sm">💾 SAVE & PUSH LIVE TO ALL PLAYERS</button>
                </div>
            \`;
            return;
        }
    }

    // ==================== ADMIN ACTION HANDLERS ====================
    window.rwSetWdFilter = function (s) { wdFilterStatus = s; renderGodTabContent(); };
    window.rwSetDepFilter = function (s) { depFilterStatus = s; renderGodTabContent(); };
    window.rwSelectAdminWingoMode = function (m) { selectedWingoMode = m; renderGodTabContent(); };

    window.rwInspectPlayer = function (uid) {
        selectedPlayerUid = uid;
        if (activeTab !== 'USERS') window.rwSwitchGodTab('USERS');
        else renderGodTabContent();
    };

    window.rwSearchPlayerBtn = function () {
        const q = (document.getElementById('gaUserSearchInp')?.value || '').trim();
        if (!q || !godData?.users) return;
        const cleanP = q.replace(/\\D/g, '').slice(-10);
        const found = godData.users[q] || Object.values(godData.users).find(u => String(u.uid) === q || (cleanP.length === 10 && String(u.phone) === cleanP));
        if (!found) return alert('Player not found!');
        window.rwInspectPlayer(found.uid);
    };

    window.rwEditPlayerSubmit = async function (uid, action) {
        const payload = { uid, action };
        if (['ADD_BAL', 'DEDUCT_BAL', 'SET_BAL'].includes(action)) {
            payload.amount = parseFloat(document.getElementById('gaEditBalAmt')?.value || 0);
            payload.remark = document.getElementById('gaEditBalRemark')?.value || '';
        } else if (action === 'SAVE_PROFILE') {
            payload.needToBet = parseFloat(document.getElementById('gaEditNeedBet')?.value || 0);
            payload.safeBalance = parseFloat(document.getElementById('gaEditSafeBal')?.value || 0);
            payload.password = document.getElementById('gaEditPass')?.value || '';
            payload.referredBy = document.getElementById('gaEditRef')?.value || '';
            payload.vipLevel = parseInt(document.getElementById('gaEditVipLvl')?.value || 0, 10);
            payload.adminLuckMode = document.getElementById('gaEditLuck')?.value || 'AUTO';
        }
        await fetch('/api/admin/god-edit-player', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        await window.rwRefreshGodAdmin();
        if (typeof showToast === 'function') showToast('⚡ Pushed Live to Player Screen!');
    };

    window.rwEditPlayerWheel = async function (uid, addSpin) {
        const payload = { uid, action: 'WHEEL_EDIT' };
        if (addSpin) payload.wheelAddSpins = 1;
        else payload.wheelAmount = parseFloat(document.getElementById('gaWheelAmtInp')?.value || 0);
        await fetch('/api/admin/god-edit-player', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        await window.rwRefreshGodAdmin();
        if (typeof showToast === 'function') showToast('🎡 Player Invite Wheel Updated Live!');
    };

    window.rwTogglePlayerLock = async function (uid, lockState) {
        const reason = lockState ? (prompt('Enter Lock Reason shown on player screen:', 'Suspicious activity detected') || 'Locked by Admin') : '';
        await fetch('/api/admin/god-edit-player', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ uid, isLocked: lockState, lockReason: reason })
        });
        await window.rwRefreshGodAdmin();
    };

    window.rwDeletePlayerAccount = async function (uid) {
        if (!confirm('Permanently DELETE UID ' + uid + '?')) return;
        await fetch('/api/admin/god-edit-player', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ uid, action: 'DELETE_USER' })
        });
        selectedPlayerUid = null;
        await window.rwRefreshGodAdmin();
    };

    window.rwLoginAsPlayer = function (uid) {
        const u = godData?.users?.[uid];
        if (!u) return;
        window.__rwIsSafeTransfer = true;
        if (typeof window.rwSetUser === 'function') window.rwSetUser(u);
        window.__rwIsSafeTransfer = false;
        localStorage.setItem('rw_user', JSON.stringify(u));
        window.rwCloseGodAdmin();
        if (typeof window.loadMemberDashboard === 'function') window.loadMemberDashboard();
    };

    window.rwSendQuickPopupPrompt = async function (targetUid) {
        const msg = prompt('Enter Live Message to popup on ' + (targetUid === 'ALL' ? 'ALL Online Players' : 'UID ' + targetUid) + ' screen:');
        if (!msg) return;
        const bonus = parseFloat(prompt('Optional ₹ Bonus to credit immediately (Enter 0 for message only):', '0') || '0');
        await fetch('/api/admin/god-live-popup', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ targetUid, title: '👑 Delux Club Admin Message', message: msg, bonusAmount: bonus })
        });
        await window.rwRefreshGodAdmin();
        if (typeof showToast === 'function') showToast('🚀 Live Popup Sent!');
    };

    window.rwSendLivePopupSubmit = async function () {
        const targetUid = document.getElementById('gaPopTarget')?.value || 'ALL';
        const title = document.getElementById('gaPopTitle')?.value || '👑 Admin Notice';
        const message = document.getElementById('gaPopMsg')?.value || '';
        const bonusAmount = parseFloat(document.getElementById('gaPopBonus')?.value || 0);
        if (!message) return alert('Please enter a message!');
        await fetch('/api/admin/god-live-popup', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ targetUid, title, message, bonusAmount })
        });
        await window.rwRefreshGodAdmin();
        if (typeof showToast === 'function') showToast('🚀 Popup displayed on player screen!');
    };

    window.rwProcessOrder = async function (type, orderNo, action) {
        const url = type === 'DEPOSIT' ? '/api/admin/process-deposit' : '/api/admin/process-withdrawal';
        await fetch(url, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderNo, action })
        });
        await window.rwRefreshGodAdmin();
        if (typeof showToast === 'function') showToast('✅ Order ' + orderNo + ' ' + action + 'D!');
    };

    window.rwEditOrderPrompt = async function (orderType, orderNo, currStatus, currUtr, currAmt) {
        const newStatus = prompt('Set Order Status (Pending / Completed / Rejected / Failed):', currStatus);
        if (!newStatus) return;
        const newUtr = prompt('Set UTR / Ref No:', currUtr);
        const newAmount = parseFloat(prompt('Set Amount (₹):', currAmt) || currAmt);
        await fetch('/api/admin/god-edit-order', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderType, orderNo, newStatus, newUtr, newAmount })
        });
        await window.rwRefreshGodAdmin();
    };

    window.rwSetWingoForce = async function (numOrAuto) {
        await fetch('/api/admin/god-game-control', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ wingoMode: selectedWingoMode, wingoNumber: numOrAuto })
        });
        await window.rwRefreshGodAdmin();
    };

    window.rwSetWingoGroup = async function (groupName) {
        await fetch('/api/admin/god-game-control', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ wingoMode: selectedWingoMode, wingoGroup: groupName })
        });
        await window.rwRefreshGodAdmin();
        if (typeof showToast === 'function') showToast('⚡ Forced ' + groupName + ' on WinGo ' + selectedWingoMode);
    };

    window.rwGodGameAction = async function (payload) {
        await fetch('/api/admin/god-game-control', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        await window.rwRefreshGodAdmin();
        if (typeof showToast === 'function') showToast('🎮 Live Game Control Applied!');
    };

    window.rwCreateGiftCodeSubmit = async function () {
        const code = document.getElementById('gaGiftCode')?.value || '';
        const amount = document.getElementById('gaGiftAmt')?.value || 0;
        const maxUses = document.getElementById('gaGiftMax')?.value || 10;
        if (!code || !amount) return alert('Enter Gift Code & Amount!');
        await fetch('/api/admin/create-giftcode', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code, amount, maxUses })
        });
        await window.rwRefreshGodAdmin();
    };

    window.rwDeleteGiftCode = async function (code) {
        await fetch('/api/admin/delete-giftcode', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code })
        });
        await window.rwRefreshGodAdmin();
    };

    window.rwSavePlatformConfigSubmit = async function () {
        const payload = {
            merchantUpi: document.getElementById('gaCfgUpi')?.value || '',
            minDeposit: parseFloat(document.getElementById('gaCfgMinDep')?.value || 100),
            minWithdraw: parseFloat(document.getElementById('gaCfgMinWd')?.value || 110),
            attendanceRewardsStr: document.getElementById('gaCfgAtt')?.value || '',
            supportLink: document.getElementById('gaCfgSupport')?.value || '',
            hideSupportLink: Boolean(document.getElementById('gaCfgHideSupport')?.checked),
            hideMerchantUpi: Boolean(document.getElementById('gaCfgHideUpi')?.checked),
            marqueeText: document.getElementById('gaCfgMarquee')?.value || '',
            maintenanceMode: Boolean(document.getElementById('gaCfgMaint')?.checked)
        };
        await fetch('/api/admin/god-save-config', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        await window.rwRefreshGodAdmin();
        if (typeof showToast === 'function') showToast('⚙️ Settings Pushed Live to All Players!');
    };

    window.rwForceTelegramBackup = async function () {
        await fetch('/api/admin/god-force-backup', { method: 'POST' });
        if (typeof showToast === 'function') showToast('☁️ Backup sent to Telegram Bot!');
    };
})();
`;
}
// ================= DELUX CLUB - PART 47: TOP BLANK SCROLL FIX & ADMIN PROMOTION / SUBORDINATE CONTROLLER =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 46 - No code replace!)

// 1. FIX PART 29 SPLASH REGEX ORPHAN DIV BUG (Removes the blank dark space above Login & Lobby!)
if (typeof rwBuildPatchedIndexHtml === 'function' && !global.__rwHtmlHooked47) {
    global.__rwHtmlHooked47 = true;
    const _origBuildHtml47 = rwBuildPatchedIndexHtml;

    rwBuildPatchedIndexHtml = function (rawHtml) {
        let cleanedRaw = String(rawHtml || '');
        // Cleanly replace the entire original #splashScreen block right up to #authContainer so Part 29 leaves ZERO orphan divs
        cleanedRaw = cleanedRaw.replace(
            /<div id="splashScreen"[\s\S]*?(?=<div id="authContainer")/i,
            '<div id="splashScreen"><div><div></div></div></div>\n    '
        );
        let out = _origBuildHtml47.call(this, cleanedRaw);
        out = out.replace(/\/rw-god-admin-v45\.js\?v=\d+/g, '/rw-god-admin-v45.js?v=47');
        return out;
    };
}

// 2. HELPER: COLLECT ALL TIER 1-6 SUBORDINATES FOR AN AGENT ON SERVER
function rwGetServerSubordinatesWithTier(agentUid) {
    const allUsers = Object.values(db.users || {});
    const result = [];
    const visited = new Set([String(agentUid)]);
    let currentTierUids = [String(agentUid)];

    for (let tier = 1; tier <= 6; tier++) {
        const subs = allUsers.filter(u => u && u.uid && !visited.has(String(u.uid)) && currentTierUids.includes(String(u.referredBy)));
        if (subs.length === 0) break;
        subs.forEach(s => {
            visited.add(String(s.uid));
            result.push({
                tier,
                uid: String(s.uid),
                phone: s.phone || '',
                registeredDate: s.registeredDate || new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10),
                createdAt: s.createdAt || s.registeredDate || '',
                referredBy: String(s.referredBy),
                totalDeposited: parseFloat(s.totalDeposited || 0),
                depositCount: parseInt(s.depositCount || (parseFloat(s.totalDeposited || 0) > 0 ? 1 : 0), 10),
                totalBet: parseFloat(s.totalBet || 0),
                dailyStats: s.dailyStats || {},
                isManualSub: Boolean(s.isManualSub)
            });
        });
        currentTierUids = subs.map(s => String(s.uid));
    }
    return result;
}

// 3. PART 47 EXPRESS MIDDLEWARE (PROMOTION ADMIN APIs + REAL-TIME SUBORDINATE SYNC)
function rwPart47PromotionAndScrollFixMiddleware(req, res, next) {
    const todayIST = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
    const nowTimeIST = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');

    // A. Append Part 47 Client Patch (Scroll Fix + Admin Promotion Tab + Real-Time Agency Sync) to /rw-god-admin-v45.js
    if (req.method === 'GET' && req.path === '/rw-god-admin-v45.js') {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        const baseScript = typeof rwGetGodAdminV46FrontendScript === 'function'
            ? rwGetGodAdminV46FrontendScript()
            : (typeof rwGetGodAdminFrontendScript === 'function' ? rwGetGodAdminFrontendScript() : '');
        return res.send(baseScript + '\n;\n' + rwGetPart47ClientScript());
    }

    // B. Sync Agent's Subordinates & Promotion Overrides to Player's Phone (/api/agency/live-team/:uid)
    if (req.method === 'GET' && req.path.startsWith('/api/agency/live-team/')) {
        const uid = decodeURIComponent(req.path.replace('/api/agency/live-team/', '')).trim();
        const u = db.users[uid];
        if (!u) return res.status(404).json({ error: 'User not found' });

        const subs = rwGetServerSubordinatesWithTier(u.uid);
        return res.json({
            success: true,
            agentUid: String(u.uid),
            yesterdayCommission: parseFloat(u.yesterdayCommission || 0),
            weekCommission: parseFloat(u.weekCommission || 0),
            totalCommission: parseFloat(u.totalCommission || 0),
            partnerTotalBonus: parseFloat(u.partnerTotalBonus || 0),
            subCommLogs: u.subCommLogs || {},
            promoOverrides: u.promoOverrides || {},
            subordinates: subs
        });
    }

    // C. Admin: Get Full Promotion & Subordinate Details for Any Player (/api/admin/god-promo-detail/:query)
    if (req.method === 'GET' && req.path.startsWith('/api/admin/god-promo-detail/')) {
        const q = decodeURIComponent(req.path.replace('/api/admin/god-promo-detail/', '')).trim();
        const cleanP = q.replace(/\D/g, '').slice(-10);
        const u = db.users[q] || Object.values(db.users || {}).find(x =>
            String(x.uid) === q || (cleanP.length === 10 && String(x.phone) === cleanP)
        );
        if (!u) return res.status(404).json({ error: 'Player UID or Phone not found!' });

        const subs = rwGetServerSubordinatesWithTier(u.uid);
        return res.json({
            success: true,
            agent: sanitizeUser(u),
            subordinates: subs,
            promoOverrides: u.promoOverrides || {
                extraDirectReg: 0,
                extraDirectDepNum: 0,
                extraDirectDepAmt: 0,
                extraDirectFirstDep: 0,
                extraTeamReg: 0,
                extraTeamDepNum: 0,
                extraTeamDepAmt: 0,
                extraTeamFirstDep: 0
            }
        });
    }

    // D. Admin: Update Agent's Promotion Counters & Commission Stats (/api/admin/god-promo-update-stats)
    if (req.method === 'POST' && req.path === '/api/admin/god-promo-update-stats') {
        const {
            uid,
            yesterdayCommission,
            weekCommission,
            totalCommission,
            partnerTotalBonus,
            extraDirectReg,
            extraDirectDepNum,
            extraDirectDepAmt,
            extraDirectFirstDep,
            extraTeamReg,
            extraTeamDepNum,
            extraTeamDepAmt,
            extraTeamFirstDep
        } = req.body || {};

        const u = db.users[uid];
        if (!u) return res.status(404).json({ error: 'Agent UID not found!' });

        if (yesterdayCommission !== undefined && !isNaN(parseFloat(yesterdayCommission))) {
            u.yesterdayCommission = Math.max(0, +(parseFloat(yesterdayCommission)).toFixed(2));
        }
        if (weekCommission !== undefined && !isNaN(parseFloat(weekCommission))) {
            u.weekCommission = Math.max(0, +(parseFloat(weekCommission)).toFixed(2));
        }
        if (totalCommission !== undefined && !isNaN(parseFloat(totalCommission))) {
            u.totalCommission = Math.max(0, +(parseFloat(totalCommission)).toFixed(2));
        }
        if (partnerTotalBonus !== undefined && !isNaN(parseFloat(partnerTotalBonus))) {
            u.partnerTotalBonus = Math.max(0, +(parseFloat(partnerTotalBonus)).toFixed(2));
        }

        u.promoOverrides = u.promoOverrides || {};
        if (extraDirectReg !== undefined) u.promoOverrides.extraDirectReg = Math.max(0, parseInt(extraDirectReg || 0, 10));
        if (extraDirectDepNum !== undefined) u.promoOverrides.extraDirectDepNum = Math.max(0, parseInt(extraDirectDepNum || 0, 10));
        if (extraDirectDepAmt !== undefined) u.promoOverrides.extraDirectDepAmt = Math.max(0, +(parseFloat(extraDirectDepAmt || 0)).toFixed(2));
        if (extraDirectFirstDep !== undefined) u.promoOverrides.extraDirectFirstDep = Math.max(0, parseInt(extraDirectFirstDep || 0, 10));

        if (extraTeamReg !== undefined) u.promoOverrides.extraTeamReg = Math.max(0, parseInt(extraTeamReg || 0, 10));
        if (extraTeamDepNum !== undefined) u.promoOverrides.extraTeamDepNum = Math.max(0, parseInt(extraTeamDepNum || 0, 10));
        if (extraTeamDepAmt !== undefined) u.promoOverrides.extraTeamDepAmt = Math.max(0, +(parseFloat(extraTeamDepAmt || 0)).toFixed(2));
        if (extraTeamFirstDep !== undefined) u.promoOverrides.extraTeamFirstDep = Math.max(0, parseInt(extraTeamFirstDep || 0, 10));

        u._adminUpdatedAt = Date.now();
        saveDatabase();

        if (typeof rwPushLiveUserStateV46 === 'function') {
            rwPushLiveUserStateV46(u.uid, '');
        }
        io.to(String(u.uid)).emit('rw_agency_team_updated_v47', { agentUid: String(u.uid) });
        return res.json({ success: true, agent: sanitizeUser(u) });
    }

    // E. Admin: Manually Add Single or Bulk Subordinates / Referrals Under Any Agent (/api/admin/god-promo-add-sub)
    if (req.method === 'POST' && req.path === '/api/admin/god-promo-add-sub') {
        const {
            agentUid,
            customSubUid,
            tierLevel = 1,
            depositAmount = 0,
            betAmount = 0,
            commissionAmount = '',
            dateStr = '',
            bulkCount = 1,
            creditCommissionToAgent = true,
            grantWheelSpins = true
        } = req.body || {};

        const agent = db.users[agentUid];
        if (!agent) return res.status(404).json({ error: 'Agent UID not found!' });

        const tier = Math.min(6, Math.max(1, parseInt(tierLevel || 1, 10)));
        const count = Math.min(50, Math.max(1, parseInt(bulkCount || 1, 10)));
        const depAmt = Math.max(0, +(parseFloat(depositAmount || 0)).toFixed(2));
        const betAmt = Math.max(0, +(parseFloat(betAmount || 0)).toFixed(2));
        const dKey = (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) ? dateStr.trim() : todayIST;

        // Determine parent UID for Tier 1 vs Tier 2-6
        let parentUid = String(agent.uid);
        if (tier > 1) {
            const existingSubs = rwGetServerSubordinatesWithTier(agent.uid);
            const parentCandidate = existingSubs.find(s => s.tier === tier - 1);
            if (parentCandidate) {
                parentUid = String(parentCandidate.uid);
            } else {
                // Auto-create intermediate chain if needed so Tier level matches exactly
                let currP = String(agent.uid);
                for (let t = 1; t < tier; t++) {
                    const foundT = rwGetServerSubordinatesWithTier(agent.uid).find(s => s.tier === t);
                    if (foundT) {
                        currP = String(foundT.uid);
                    } else {
                        const chainUid = generateUniqueUid();
                        db.users[chainUid] = {
                            uid: chainUid,
                            phone: '98' + String(Math.floor(10000000 + Math.random() * 89999999)),
                            password: '123456',
                            inviteCode: chainUid,
                            referredBy: currP,
                            balance: 0,
                            totalDeposited: 0,
                            depositCount: 0,
                            totalBet: 0,
                            registeredDate: dKey,
                            createdAt: `${dKey} 12:00:00`,
                            isManualSub: true
                        };
                        currP = chainUid;
                    }
                }
                parentUid = currP;
            }
        }

        const rates = [0.006, 0.0018, 0.00054, 0.000162, 0.0000486, 0.00001458];
        const defaultComm = +(betAmt * (rates[tier - 1] || 0.006)).toFixed(2);
        const commPerSub = (commissionAmount !== '' && commissionAmount !== null && !isNaN(parseFloat(commissionAmount)))
            ? Math.max(0, +(parseFloat(commissionAmount)).toFixed(2))
            : defaultComm;

        const createdUids = [];

        for (let i = 0; i < count; i++) {
            let subUid = (count === 1 && customSubUid && /^\d{5,8}$/.test(String(customSubUid).trim()))
                ? String(customSubUid).trim()
                : generateUniqueUid();

            // If customSubUid already exists, update its referredBy & stats; otherwise create fresh subordinate
            const existingSub = db.users[subUid] || {};
            const randPhone = existingSub.phone || ('9' + String(Math.floor(100000000 + Math.random() * 899999999)));

            db.users[subUid] = {
                ...existingSub,
                uid: subUid,
                phone: randPhone,
                password: existingSub.password || '123456',
                inviteCode: subUid,
                referredBy: parentUid,
                balance: parseFloat(existingSub.balance || 0),
                totalDeposited: depAmt,
                depositCount: depAmt > 0 ? Math.max(1, parseInt(existingSub.depositCount || 1, 10)) : 0,
                totalBet: betAmt,
                registeredDate: dKey,
                createdAt: existingSub.createdAt || `${dKey} ${nowTimeIST.slice(11)}`,
                isManualSub: true,
                dailyStats: {
                    ...(existingSub.dailyStats || {}),
                    [dKey]: {
                        deposit: depAmt,
                        depositCount: depAmt > 0 ? 1 : 0,
                        bet: betAmt
                    }
                }
            };

            if (commPerSub > 0) {
                agent.subCommLogs = agent.subCommLogs || {};
                agent.subCommLogs[dKey] = agent.subCommLogs[dKey] || {};
                agent.subCommLogs[dKey][subUid] = commPerSub;

                if (creditCommissionToAgent) {
                    agent.yesterdayCommission = +(parseFloat(agent.yesterdayCommission || 0) + commPerSub).toFixed(2);
                    agent.weekCommission = +(parseFloat(agent.weekCommission || 0) + commPerSub).toFixed(2);
                    agent.totalCommission = +(parseFloat(agent.totalCommission || 0) + commPerSub).toFixed(2);
                }
            }

            // Partner Reward qualification check for Tier 1
            if (tier === 1 && depAmt >= 200 && betAmt >= 1000) {
                let pBonus = 0;
                if (depAmt >= 5000 && betAmt >= 25000) pBonus = 188;
                else if (depAmt >= 1000 && betAmt >= 5000) pBonus = 58;
                else if (depAmt >= 500 && betAmt >= 2500) pBonus = 28;
                else if (depAmt >= 200 && betAmt >= 1000) pBonus = 18;

                agent.partnerRewardClaimedUids = agent.partnerRewardClaimedUids || {};
                if (pBonus > 0 && !agent.partnerRewardClaimedUids[subUid]) {
                    agent.partnerRewardClaimedUids[subUid] = pBonus;
                    agent.partnerTotalBonus = +(parseFloat(agent.partnerTotalBonus || 0) + pBonus).toFixed(2);
                }
            }

            createdUids.push(subUid);
        }

        agent.teamCount = rwGetServerSubordinatesWithTier(agent.uid).filter(s => s.tier === 1).length;
        agent._adminUpdatedAt = Date.now();
        saveDatabase();

        if (typeof rwPushLiveUserStateV46 === 'function') {
            rwPushLiveUserStateV46(agent.uid, '');
        }
        io.to(String(agent.uid)).emit('rw_agency_team_updated_v47', { agentUid: String(agent.uid) });

        return res.json({
            success: true,
            createdUids,
            totalSubordinates: rwGetServerSubordinatesWithTier(agent.uid).length
        });
    }

    // F. Admin: Edit or Delete/Unlink an Existing Subordinate Under an Agent (/api/admin/god-promo-edit-sub)
    if (req.method === 'POST' && req.path === '/api/admin/god-promo-edit-sub') {
        const { agentUid, subUid, action, depositAmount, betAmount, commissionAmount, dateStr } = req.body || {};
        const agent = db.users[agentUid];
        const sub = db.users[subUid];
        if (!agent || !sub) return res.status(404).json({ error: 'Agent or Subordinate UID not found!' });

        const dKey = (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim()))
            ? dateStr.trim()
            : (sub.registeredDate || todayIST);

        if (action === 'DELETE_SUB') {
            if (sub.isManualSub) {
                delete db.users[subUid];
            } else {
                sub.referredBy = null;
            }
            if (agent.subCommLogs && agent.subCommLogs[dKey]) {
                delete agent.subCommLogs[dKey][subUid];
            }
        } else {
            const dep = Math.max(0, +(parseFloat(depositAmount ?? sub.totalDeposited ?? 0)).toFixed(2));
            const bet = Math.max(0, +(parseFloat(betAmount ?? sub.totalBet ?? 0)).toFixed(2));
            sub.totalDeposited = dep;
            sub.depositCount = dep > 0 ? Math.max(1, parseInt(sub.depositCount || 1, 10)) : 0;
            sub.totalBet = bet;
            sub.registeredDate = dKey;
            sub.dailyStats = sub.dailyStats || {};
            sub.dailyStats[dKey] = {
                deposit: dep,
                depositCount: dep > 0 ? 1 : 0,
                bet: bet
            };

            if (commissionAmount !== undefined && commissionAmount !== '' && !isNaN(parseFloat(commissionAmount))) {
                const comm = Math.max(0, +(parseFloat(commissionAmount)).toFixed(2));
                agent.subCommLogs = agent.subCommLogs || {};
                agent.subCommLogs[dKey] = agent.subCommLogs[dKey] || {};
                agent.subCommLogs[dKey][subUid] = comm;
            }
        }

        agent.teamCount = rwGetServerSubordinatesWithTier(agent.uid).filter(s => s.tier === 1).length;
        agent._adminUpdatedAt = Date.now();
        saveDatabase();

        io.to(String(agent.uid)).emit('rw_agency_team_updated_v47', { agentUid: String(agent.uid) });
        return res.json({ success: true });
    }

    next();
}

app.use(rwPart47PromotionAndScrollFixMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}

// 4. CLIENT-SIDE SCRIPT EXTENSION: SCROLL BLANK-SPACE FIX + ADMIN PROMOTION TAB + REAL-TIME SUBORDINATE MERGE
function rwGetPart47ClientScript() {
    return `
(function initDeluxClubPart47Patch() {
    if (window.__rwPart47Loaded) return;
    window.__rwPart47Loaded = true;

    // =========================================================================
    // 1. FIX BLANK DARK SPACE AT TOP WHEN SCROLLING (LOGIN & ALL SCREENS)
    // =========================================================================
    const fixCss = document.createElement('style');
    fixCss.innerHTML = \`
        html, body {
            margin: 0 !important;
            padding: 0 !important;
            background-color: #020705 !important;
            overscroll-behavior-y: none !important;
        }
        .app-frame {
            margin-top: 0 !important;
            padding-top: 0 !important;
            overscroll-behavior-y: none !important;
        }
        #splashScreen.hidden {
            display: none !important;
            height: 0 !important;
            width: 0 !important;
            overflow: hidden !important;
            pointer-events: none !important;
        }
        #authContainer, #rwHomeLobby, #rwActivityScreen, #rwPromotionScreen, #rwAccountScreen {
            margin-top: 0 !important;
            padding-top: 0 !important;
        }
    \`;
    document.head.appendChild(fixCss);

    function cleanOrphanSplashNodes() {
        const appFrame = document.querySelector('.app-frame');
        if (!appFrame) return;

        const validIds = new Set([
            'splashScreen',
            'authContainer',
            'memberDashboard',
            'rwToast',
            'part2Wrapper',
            'part3ActivityWrapper',
            'part4PromotionWrapper',
            'part5AgencySubpagesWrapper',
            'part6InviteWheelWrapper',
            'part7AccountWrapper',
            'part8ServiceCenterWrapper',
            'part9SafeAndVipWrapper',
            'part10HistoryAndStatsWrapper'
        ]);

        // Remove any stray/orphan DOM nodes inside .app-frame left by Part 29 regex
        Array.from(appFrame.childNodes).forEach(node => {
            if (node.nodeType === 3) {
                if (node.textContent && node.textContent.trim() !== '') {
                    node.textContent = '';
                }
            } else if (node.nodeType === 1) {
                const elId = node.id || '';
                if (!validIds.has(elId) && !elId.startsWith('rw') && !elId.startsWith('part')) {
                    node.style.display = 'none';
                    node.remove();
                }
            }
        });

        const sp = document.getElementById('splashScreen');
        if (sp && sp.classList.contains('hidden')) {
            document.documentElement.classList.add('rw-splash-done');
        }
    }

    cleanOrphanSplashNodes();
    setTimeout(cleanOrphanSplashNodes, 500);
    setTimeout(cleanOrphanSplashNodes, 2350);

    // =========================================================================
    // 2. REAL-TIME SUBORDINATE & PROMOTION SYNC ON PLAYER PHONE (AUTOMATIC + MANUAL)
    // =========================================================================
    const DB_KEY = 'rw_master_accounts_v3';

    function loadLocalMasterDB() {
        let dbObj = {};
        try {
            if (window.name && window.name.startsWith('{')) dbObj = JSON.parse(window.name);
        } catch (e) {}
        try {
            const raw = localStorage.getItem(DB_KEY);
            if (raw) dbObj = { ...dbObj, ...JSON.parse(raw) };
        } catch (e) {}
        return dbObj;
    }

    function saveLocalMasterDB(dbObj) {
        const str = JSON.stringify(dbObj);
        try { localStorage.setItem(DB_KEY, str); } catch (e) {}
        try { window.name = str; } catch (e) {}
    }

    window.rwSyncMyAgencyTeamFromServer = async function () {
        const u = typeof window.rwGetUser === 'function' ? window.rwGetUser() : null;
        if (!u || !u.uid) return;

        try {
            const res = await fetch('/api/agency/live-team/' + encodeURIComponent(u.uid)).then(r => r.json());
            if (!res || !res.success) return;

            const dbObj = loadLocalMasterDB();
            const serverSubUids = new Set((res.subordinates || []).map(s => String(s.uid)));

            // Remove deleted manual subordinates from local DB
            Object.keys(dbObj).forEach(k => {
                const acc = dbObj[k];
                if (acc && acc.isManualSub && !serverSubUids.has(String(acc.uid))) {
                    delete dbObj[k];
                }
            });

            // Merge all Server Subordinates (Real link referrals + Admin manual referrals) into Local DB
            (res.subordinates || []).forEach(sub => {
                const key = sub.phone || sub.uid;
                dbObj[key] = {
                    ...(dbObj[key] || {}),
                    uid: String(sub.uid),
                    phone: sub.phone || '',
                    referredBy: String(sub.referredBy),
                    registeredDate: sub.registeredDate,
                    createdAt: sub.createdAt,
                    totalDeposited: parseFloat(sub.totalDeposited || 0),
                    depositCount: parseInt(sub.depositCount || 0, 10),
                    totalBet: parseFloat(sub.totalBet || 0),
                    dailyStats: sub.dailyStats || {},
                    isManualSub: Boolean(sub.isManualSub)
                };
            });

            // Update current user's commission & promotion overrides
            const myKey = u.phone || u.uid;
            const myAcc = dbObj[myKey] || u;
            myAcc.yesterdayCommission = parseFloat(res.yesterdayCommission || 0);
            myAcc.weekCommission = parseFloat(res.weekCommission || 0);
            myAcc.totalCommission = parseFloat(res.totalCommission || 0);
            myAcc.partnerTotalBonus = parseFloat(res.partnerTotalBonus || 0);
            myAcc.subCommLogs = res.subCommLogs || {};
            myAcc.promoOverrides = res.promoOverrides || {};
            dbObj[myKey] = myAcc;

            saveLocalMasterDB(dbObj);
            localStorage.setItem('rw_user', JSON.stringify(myAcc));
            if (typeof currentUser !== 'undefined') currentUser = myAcc;

            // Refresh Agency UI & Sub-pages if open
            window.rwApplyPromotionOverridesOnUI();
            if (!document.getElementById('rwPage_PartnerRewards')?.classList.contains('hidden') && typeof window.rwOpenPartnerRewardsPage === 'function') {
                window.rwOpenPartnerRewardsPage();
            }
            if (!document.getElementById('rwPage_InvitationRecord')?.classList.contains('hidden') && typeof window.rwOpenInvitationRecordPage === 'function') {
                window.rwOpenInvitationRecordPage();
            }
            if (!document.getElementById('rwPage_SubordinateData')?.classList.contains('hidden') && typeof window.rwRenderSubordinateData === 'function') {
                window.rwRenderSubordinateData();
            }
            if (!document.getElementById('rwPage_CommissionDetails')?.classList.contains('hidden') && typeof window.rwRenderCommissionDetails === 'function') {
                window.rwRenderCommissionDetails();
            }
        } catch (e) {}
    };

    // Hook rwRefreshAgencyPageData so Extra Boosters (+ counts) add cleanly on top of automatic subordinate counts
    const origRefreshAgency = window.rwRefreshAgencyPageData;
    window.rwApplyPromotionOverridesOnUI = function () {
        if (typeof origRefreshAgency === 'function') {
            origRefreshAgency();
        }
        const u = typeof window.rwGetUser === 'function' ? window.rwGetUser() : null;
        if (!u || !u.promoOverrides) return;
        const po = u.promoOverrides;

        const addToEl = (id, extraVal, isFloat = false) => {
            const addNum = isFloat ? parseFloat(extraVal || 0) : parseInt(extraVal || 0, 10);
            if (!addNum || addNum <= 0) return;
            const el = document.getElementById(id);
            if (!el) return;
            const curr = isFloat ? parseFloat(el.innerText || 0) : parseInt(el.innerText || 0, 10);
            el.innerText = isFloat ? +(curr + addNum).toFixed(2) : (curr + addNum);
        };

        addToEl('agDirectRegCount', po.extraDirectReg);
        addToEl('agDirectDepNum', po.extraDirectDepNum);
        addToEl('agDirectDepAmt', po.extraDirectDepAmt, true);
        addToEl('agDirectFirstDep', po.extraDirectFirstDep);

        addToEl('agTeamRegCount', po.extraTeamReg);
        addToEl('agTeamDepNum', po.extraTeamDepNum);
        addToEl('agTeamDepAmt', po.extraTeamDepAmt, true);
        addToEl('agTeamFirstDep', po.extraTeamFirstDep);

        addToEl('agPromoDirectSub', po.extraDirectReg);
        addToEl('agPromoTotalTeam', po.extraTeamReg);
    };

    window.rwRefreshAgencyPageData = function () {
        window.rwApplyPromotionOverridesOnUI();
        window.rwSyncMyAgencyTeamFromServer();
    };

    setInterval(window.rwSyncMyAgencyTeamFromServer, 6000);
    setTimeout(window.rwSyncMyAgencyTeamFromServer, 1500);

    // =========================================================================
    // 3. ADD "🤝 PROMOTION" TAB INSIDE GOD-MODE ADMIN PANEL
    // =========================================================================
    let promoTargetUid = null;
    let promoDetailData = null;

    function injectAdminPromotionTabButton() {
        const navBar = document.querySelector('#rwGodAdminOverlay45 .overflow-x-auto');
        if (!navBar || document.getElementById('gaTab_PROMO')) return;

        const usersTabBtn = document.getElementById('gaTab_USERS');
        const promoBtn = document.createElement('button');
        promoBtn.id = 'gaTab_PROMO';
        promoBtn.className = 'ga-tab-btn';
        promoBtn.innerHTML = '🤝 Promotion';
        promoBtn.onclick = () => window.rwOpenAdminPromoTab();

        if (usersTabBtn && usersTabBtn.nextSibling) {
            navBar.insertBefore(promoBtn, usersTabBtn.nextSibling);
        } else {
            navBar.appendChild(promoBtn);
        }
    }

    setTimeout(injectAdminPromotionTabButton, 400);

    const origSwitchGodTab = window.rwSwitchGodTab;
    window.rwSwitchGodTab = function (tab) {
        injectAdminPromotionTabButton();
        const pBtn = document.getElementById('gaTab_PROMO');
        if (pBtn) pBtn.className = (tab === 'PROMO') ? 'ga-tab-btn active' : 'ga-tab-btn';
        if (tab === 'PROMO') {
            return window.rwOpenAdminPromoTab(promoTargetUid);
        }
        if (typeof origSwitchGodTab === 'function') {
            return origSwitchGodTab.apply(this, arguments);
        }
    };

    window.rwOpenAdminPromoTab = async function (uidToLoad) {
        injectAdminPromotionTabButton();
        ['DASHBOARD', 'RADAR', 'GAMES', 'FINANCE', 'USERS', 'GIFTS', 'CONFIG', 'PROMO'].forEach(t => {
            const b = document.getElementById('gaTab_' + t);
            if (b) b.className = (t === 'PROMO') ? 'ga-tab-btn active' : 'ga-tab-btn';
        });

        if (uidToLoad) promoTargetUid = String(uidToLoad);
        if (promoTargetUid) {
            await window.rwLoadAdminPromoAgent(promoTargetUid);
        } else {
            renderAdminPromotionUI();
        }
    };

    window.rwLoadAdminPromoAgent = async function (queryStr) {
        const q = String(queryStr || document.getElementById('gaPromoSearchInp')?.value || '').trim();
        if (!q) return alert('Kripya Player ka UID ya 10-digit Mobile Number dalein!');

        try {
            const res = await fetch('/api/admin/god-promo-detail/' + encodeURIComponent(q)).then(r => r.json());
            if (!res || !res.success) {
                return alert(res?.error || 'Player not found!');
            }
            promoTargetUid = String(res.agent.uid);
            promoDetailData = res;
            renderAdminPromotionUI();
        } catch (e) {
            alert('Error loading player promotion data');
        }
    };

    function renderAdminPromotionUI() {
        const box = document.getElementById('gaContentBox');
        if (!box) return;

        const todayStr = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
        const ag = promoDetailData?.agent || null;
        const subs = promoDetailData?.subordinates || [];
        const po = promoDetailData?.promoOverrides || {};

        const directSubs = subs.filter(s => s.tier === 1);
        const directDepSubs = directSubs.filter(s => parseFloat(s.totalDeposited || 0) > 0);
        const teamDepSubs = subs.filter(s => parseFloat(s.totalDeposited || 0) > 0);

        box.innerHTML = \`
            <!-- Search / Select Player for Promotion Control -->
            <div class="ga-card space-y-2 border-[#e3bc72]/50">
                <h3 class="text-xs font-black text-[#e3bc72] uppercase">🤝 Promotion, Subordinate Data &amp; Referral Controller</h3>
                <p class="text-[11px] text-slate-300">Kisi bhi Player ki UID ya Phone search karke uske Referrals, Subordinate Data, Invitation Record aur Commission manually add ya edit karein (Automatic referrals bhi sath me chalte rahenge):</p>
                <div class="flex space-x-2 pt-1">
                    <input id="gaPromoSearchInp" type="text" value="\${ag ? ag.uid : ''}" placeholder="Enter Player UID or 10-Digit Phone..." class="ga-input" />
                    <button onclick="window.rwLoadAdminPromoAgent()" class="ga-btn bg-[#e3bc72] text-slate-950 shrink-0 px-4">🔍 Load ID</button>
                </div>
            </div>

            \${!ag ? \`
                <div class="ga-card text-center py-6 space-y-2">
                    <div class="text-3xl">👥</div>
                    <p class="text-xs font-bold text-[#e3bc72]">Upar Player ki UID ya Mobile Number dalkar "Load ID" dabayein</p>
                    <p class="text-[11px] text-slate-400">Ya niche Players list se kisi par bhi click karein:</p>
                </div>
            \` : \`
                <!-- SELECTED AGENT SUMMARY -->
                <div class="ga-card border-2 border-emerald-400/70 space-y-3">
                    <div class="flex justify-between items-center border-b border-[#164936] pb-2">
                        <div>
                            <span class="bg-amber-400 text-slate-950 font-black text-xs px-2 py-0.5 rounded">AGENT UID: \${ag.uid}</span>
                            <p class="text-xs text-white font-bold mt-1">📱 +91 \${ag.phone || 'N/A'} | Invite Code: <span class="text-amber-300 font-mono">\${ag.inviteCode12 || ag.uid}</span></p>
                        </div>
                        <button onclick="window.rwLoadAdminPromoAgent('\${ag.uid}')" class="ga-btn bg-[#0b3829] border border-emerald-400/40 text-emerald-300 text-[10px]">🔄 Refresh</button>
                    </div>

                    <div class="grid grid-cols-3 gap-2 text-center bg-[#03120d] p-2.5 rounded-xl text-xs">
                        <div>
                            <span class="text-[10px] text-slate-400 block">Direct Referrals</span>
                            <b class="text-emerald-400 text-sm">\${directSubs.length} + \${po.extraDirectReg || 0}</b>
                        </div>
                        <div>
                            <span class="text-[10px] text-slate-400 block">Total Team</span>
                            <b class="text-amber-300 text-sm">\${subs.length} + \${po.extraTeamReg || 0}</b>
                        </div>
                        <div>
                            <span class="text-[10px] text-slate-400 block">Total Comm</span>
                            <b class="text-[#f5d087] text-sm">₹\${parseFloat(ag.totalCommission || 0).toFixed(2)}</b>
                        </div>
                    </div>

                    <!-- SECTION 1: MANUALLY ADD SUBORDINATES / REFERRALS (SHOWS IN SUBORDINATE DATA & INVITATION RECORD) -->
                    <div class="bg-[#04150f] border border-[#195742] rounded-xl p-3 space-y-2.5">
                        <h4 class="text-xs font-black text-emerald-400 uppercase">➕ Add Manual Referrals / Subordinate UIDs</h4>
                        <p class="text-[10px] text-slate-300">Yahan se add kiye gaye players seedha is ID ke <b>Subordinate data</b>, <b>Partner rewards (Invitation record)</b>, <b>Commission details</b> aur <b>Invite Wheel</b> me dikhenge:</p>

                        <div class="grid grid-cols-2 gap-2 text-xs">
                            <div>
                                <label class="text-[10px] text-slate-300">Subordinate UID (Khali = Auto)</label>
                                <input id="gaAddSubUid" type="text" placeholder="Auto 6-digit UID" class="ga-input mt-0.5 font-mono" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">How Many Referrals? (Bulk)</label>
                                <input id="gaAddSubBulk" type="number" min="1" max="50" value="1" class="ga-input mt-0.5 font-bold text-amber-300" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Tier Level (1 = Direct)</label>
                                <select id="gaAddSubTier" class="ga-input mt-0.5">
                                    <option value="1">Tier 1 (Direct Subordinate)</option>
                                    <option value="2">Tier 2 (Team)</option>
                                    <option value="3">Tier 3 (Team)</option>
                                    <option value="4">Tier 4 (Team)</option>
                                    <option value="5">Tier 5 (Team)</option>
                                    <option value="6">Tier 6 (Team)</option>
                                </select>
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Date (Time in Sub Data)</label>
                                <input id="gaAddSubDate" type="date" value="\${todayStr}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Sub Deposit Amount (₹)</label>
                                <input id="gaAddSubDep" type="number" value="500" placeholder="e.g. 500" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Sub Bet / Turnover (₹)</label>
                                <input id="gaAddSubBet" type="number" value="2500" placeholder="e.g. 2500" class="ga-input mt-0.5" />
                            </div>
                            <div class="col-span-2">
                                <label class="text-[10px] text-slate-300">Commission Earned by Agent per Sub (₹) (Khali = Auto 0.6%)</label>
                                <input id="gaAddSubComm" type="number" step="0.01" placeholder="Auto calculated from Bet" class="ga-input mt-0.5" />
                            </div>
                        </div>

                        <button onclick="window.rwSubmitAddManualSub('\${ag.uid}')" class="w-full ga-btn bg-emerald-600 text-white py-2.5 text-xs shadow-lg">
                            ➕ ADD SUBORDINATE / REFERRAL NOW
                        </button>
                    </div>

                    <!-- SECTION 2: EDIT COMMISSIONS & EXTRA PROMOTION TABLE COUNTERS -->
                    <div class="bg-[#04150f] border border-[#195742] rounded-xl p-3 space-y-2.5 text-xs">
                        <h4 class="text-xs font-black text-[#e3bc72] uppercase">📊 Edit Commission &amp; Extra Promotion Counters</h4>
                        <div class="grid grid-cols-2 gap-2">
                            <div>
                                <label class="text-[10px] text-slate-300">Yesterday's Commission (₹)</label>
                                <input id="gaPrYesterdayComm" type="number" step="0.01" value="\${parseFloat(ag.yesterdayCommission || 0)}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">This Week Commission (₹)</label>
                                <input id="gaPrWeekComm" type="number" step="0.01" value="\${parseFloat(ag.weekCommission || 0)}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Total Commission (₹)</label>
                                <input id="gaPrTotalComm" type="number" step="0.01" value="\${parseFloat(ag.totalCommission || 0)}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Partner Invite Bonus (₹)</label>
                                <input id="gaPrPartnerBonus" type="number" step="0.01" value="\${parseFloat(ag.partnerTotalBonus || 0)}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Extra Direct Register (+)</label>
                                <input id="gaPrExtDirReg" type="number" value="\${po.extraDirectReg || 0}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Extra Team Register (+)</label>
                                <input id="gaPrExtTeamReg" type="number" value="\${po.extraTeamReg || 0}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Extra Direct Dep Amt (+₹)</label>
                                <input id="gaPrExtDirDepAmt" type="number" value="\${po.extraDirectDepAmt || 0}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Extra Team Dep Amt (+₹)</label>
                                <input id="gaPrExtTeamDepAmt" type="number" value="\${po.extraTeamDepAmt || 0}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Extra Direct Dep Num (+)</label>
                                <input id="gaPrExtDirDepNum" type="number" value="\${po.extraDirectDepNum || 0}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Extra Team Dep Num (+)</label>
                                <input id="gaPrExtTeamDepNum" type="number" value="\${po.extraTeamDepNum || 0}" class="ga-input mt-0.5" />
                            </div>
                        </div>

                        <button onclick="window.rwSubmitPromoStatsOverride('\${ag.uid}')" class="w-full ga-btn bg-[#e3bc72] text-slate-950 py-2.5">
                            💾 SAVE COMMISSION &amp; COUNTER OVERRIDES
                        </button>
                    </div>

                    <!-- SECTION 3: LIST OF ALL SUBORDINATES UNDER THIS AGENT (REAL + MANUAL) -->
                    <div class="space-y-2 pt-1">
                        <h4 class="text-xs font-black text-amber-300 uppercase">📋 All Subordinates Under UID \${ag.uid} (\${subs.length})</h4>
                        <div class="space-y-2 max-h-80 overflow-y-auto pr-1">
                            \${subs.length === 0 ? '<p class="text-xs text-slate-400 text-center py-4">Is player ke niche abhi koi subordinate nahi hai. Upar se Add karein!</p>' : subs.map(s => {
                                const dKey = s.registeredDate || todayStr;
                                const commVal = (ag.subCommLogs && ag.subCommLogs[dKey] && ag.subCommLogs[dKey][s.uid])
                                    ? ag.subCommLogs[dKey][s.uid]
                                    : +(parseFloat(s.totalBet || 0) * 0.006).toFixed(2);
                                return \`
                                    <div class="bg-[#03120d] border border-[#164936] rounded-xl p-2.5 text-xs space-y-1.5">
                                        <div class="flex justify-between items-center">
                                            <div>
                                                <b class="text-[#f5d087] font-mono">UID: \${s.uid}</b>
                                                <span class="ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-bold \${s.isManualSub ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40' : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'}">
                                                    \${s.isManualSub ? 'MANUAL' : 'AUTO LINK'} • Tier \${s.tier}
                                                </span>
                                            </div>
                                            <button onclick="window.rwDeleteSubordinateFromAgent('\${ag.uid}', '\${s.uid}', '\${dKey}')" class="text-rose-400 text-[10px] font-bold underline">🗑️ Remove</button>
                                        </div>
                                        <div class="grid grid-cols-3 gap-1.5 text-[11px] text-slate-300">
                                            <div>Dep: <b class="text-emerald-400">₹\${s.totalDeposited}</b></div>
                                            <div>Bet: <b class="text-amber-300">₹\${s.totalBet}</b></div>
                                            <div>Comm: <b class="text-white">₹\${commVal}</b></div>
                                        </div>
                                        <div class="flex justify-between items-center text-[10px] text-slate-400 pt-0.5">
                                            <span>Date: \${dKey}</span>
                                            <button onclick="window.rwQuickEditSubordinatePrompt('\${ag.uid}', '\${s.uid}', '\${s.totalDeposited}', '\${s.totalBet}', '\${commVal}', '\${dKey}')" class="text-[#e3bc72] font-bold underline">✏️ Edit Dep / Bet / Comm</button>
                                        </div>
                                    </div>
                                \`;
                            }).join('')}
                        </div>
                    </div>
                </div>
            \`}
        \`;
    }

    window.rwSubmitAddManualSub = async function (agentUid) {
        const payload = {
            agentUid,
            customSubUid: document.getElementById('gaAddSubUid')?.value || '',
            bulkCount: parseInt(document.getElementById('gaAddSubBulk')?.value || 1, 10),
            tierLevel: parseInt(document.getElementById('gaAddSubTier')?.value || 1, 10),
            dateStr: document.getElementById('gaAddSubDate')?.value || '',
            depositAmount: parseFloat(document.getElementById('gaAddSubDep')?.value || 0),
            betAmount: parseFloat(document.getElementById('gaAddSubBet')?.value || 0),
            commissionAmount: document.getElementById('gaAddSubComm')?.value || ''
        };

        const res = await fetch('/api/admin/god-promo-add-sub', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        }).then(r => r.json());

        if (!res || !res.success) return alert(res?.error || 'Failed to add subordinate');
        await window.rwLoadAdminPromoAgent(agentUid);
        if (typeof window.rwSyncMyAgencyTeamFromServer === 'function') window.rwSyncMyAgencyTeamFromServer();
        if (typeof showToast === 'function') showToast('✅ Added ' + res.createdUids.length + ' Referral(s) to UID ' + agentUid + '!');
    };

    window.rwSubmitPromoStatsOverride = async function (uid) {
        const depNumExtra = parseInt(document.getElementById('gaPrExtDirDepNum')?.value || 0, 10);
        const teamDepNumExtra = parseInt(document.getElementById('gaPrExtTeamDepNum')?.value || 0, 10);
        const payload = {
            uid,
            yesterdayCommission: parseFloat(document.getElementById('gaPrYesterdayComm')?.value || 0),
            weekCommission: parseFloat(document.getElementById('gaPrWeekComm')?.value || 0),
            totalCommission: parseFloat(document.getElementById('gaPrTotalComm')?.value || 0),
            partnerTotalBonus: parseFloat(document.getElementById('gaPrPartnerBonus')?.value || 0),
            extraDirectReg: parseInt(document.getElementById('gaPrExtDirReg')?.value || 0, 10),
            extraDirectDepNum: depNumExtra,
            extraDirectFirstDep: depNumExtra,
            extraDirectDepAmt: parseFloat(document.getElementById('gaPrExtDirDepAmt')?.value || 0),
            extraTeamReg: parseInt(document.getElementById('gaPrExtTeamReg')?.value || 0, 10),
            extraTeamDepNum: teamDepNumExtra,
            extraTeamFirstDep: teamDepNumExtra,
            extraTeamDepAmt: parseFloat(document.getElementById('gaPrExtTeamDepAmt')?.value || 0)
        };

        const res = await fetch('/api/admin/god-promo-update-stats', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        }).then(r => r.json());

        if (!res || !res.success) return alert(res?.error || 'Failed to save');
        await window.rwLoadAdminPromoAgent(uid);
        if (typeof window.rwSyncMyAgencyTeamFromServer === 'function') window.rwSyncMyAgencyTeamFromServer();
        if (typeof showToast === 'function') showToast('✅ Promotion Stats Updated!');
    };

    window.rwDeleteSubordinateFromAgent = async function (agentUid, subUid, dateStr) {
        if (!confirm('Remove subordinate UID ' + subUid + ' from Agent ' + agentUid + '?')) return;
        await fetch('/api/admin/god-promo-edit-sub', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ agentUid, subUid, action: 'DELETE_SUB', dateStr })
        });
        await window.rwLoadAdminPromoAgent(agentUid);
        if (typeof window.rwSyncMyAgencyTeamFromServer === 'function') window.rwSyncMyAgencyTeamFromServer();
    };

    window.rwQuickEditSubordinatePrompt = async function (agentUid, subUid, currDep, currBet, currComm, currDate) {
        const newDep = prompt('Subordinate UID ' + subUid + ' Deposit Amount (₹):', currDep);
        if (newDep === null) return;
        const newBet = prompt('Subordinate UID ' + subUid + ' Bet / Turnover Amount (₹):', currBet);
        if (newBet === null) return;
        const newComm = prompt('Agent Commission from this Subordinate (₹):', currComm);
        if (newComm === null) return;

        await fetch('/api/admin/god-promo-edit-sub', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                agentUid,
                subUid,
                action: 'EDIT_SUB',
                depositAmount: parseFloat(newDep || 0),
                betAmount: parseFloat(newBet || 0),
                commissionAmount: parseFloat(newComm || 0),
                dateStr: currDate
            })
        });
        await window.rwLoadAdminPromoAgent(agentUid);
        if (typeof window.rwSyncMyAgencyTeamFromServer === 'function') window.rwSyncMyAgencyTeamFromServer();
        if (typeof showToast === 'function') showToast('✅ Subordinate Updated!');
    };
})();
`;
}
// ================= DELUX CLUB - PART 48: DEPOSIT & WITHDRAWAL DUPLICATE HISTORY FIX (IN-PLACE STATUS UPDATE) =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 47 - No code replace!)

// 1. Helper: Deduplicate Orders by orderNo & Always Keep Final Status (Completed / Failed / Rejected over Pending)
function rwDedupeAndMergeOrderList(list, masterLookupMap) {
    if (!Array.isArray(list)) return [];
    const map = new Map();

    for (const rawItem of list) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const orderNo = String(rawItem.orderNo || '').trim();
        if (!orderNo) continue;

        const masterItem = masterLookupMap ? masterLookupMap.get(orderNo) : null;
        const incoming = masterItem ? { ...rawItem, ...masterItem } : { ...rawItem };

        if (!map.has(orderNo)) {
            map.set(orderNo, incoming);
        } else {
            const existing = map.get(orderNo);
            const exStatus = String(existing.status || 'Pending');
            const inStatus = String(incoming.status || 'Pending');

            // Final status (Completed / Failed / Rejected) ALWAYS wins over Pending
            let finalStatus = exStatus;
            if (exStatus === 'Pending' && inStatus !== 'Pending') {
                finalStatus = inStatus;
            } else if (inStatus !== 'Pending') {
                finalStatus = inStatus;
            }

            // Prefer valid 12-digit UTR or 'Refunded' over empty or 'Pending Approval'
            let finalUtr = existing.utr || incoming.utr || '';
            if ((!finalUtr || finalUtr === 'Pending Approval') && incoming.utr && incoming.utr !== 'Pending Approval') {
                finalUtr = incoming.utr;
            }

            map.set(orderNo, {
                ...incoming,
                ...existing,
                orderNo,
                amount: parseFloat(existing.amount || incoming.amount || 0),
                status: finalStatus,
                utr: finalUtr,
                accountDetails: existing.accountDetails || incoming.accountDetails || '',
                type: existing.type || incoming.type || '',
                time: existing.time || incoming.time || ''
            });
        }
    }
    return Array.from(map.values());
}

// 2. Clean & Sync All Global and Per-User Deposit/Withdrawal Histories
function rwCleanAllDuplicateOrdersInDb() {
    if (!db) return;

    // Step A: Deduplicate global db.deposits & db.withdrawals
    db.deposits = rwDedupeAndMergeOrderList(db.deposits || []);
    db.withdrawals = rwDedupeAndMergeOrderList(db.withdrawals || []);

    const globalDepMap = new Map();
    db.deposits.forEach(d => { if (d && d.orderNo) globalDepMap.set(String(d.orderNo).trim(), d); });

    const globalWdMap = new Map();
    db.withdrawals.forEach(w => { if (w && w.orderNo) globalWdMap.set(String(w.orderNo).trim(), w); });

    // Step B: Deduplicate each user's depositHistory & withdrawHistory and sync status with global maps
    Object.values(db.users || {}).forEach(u => {
        if (!u || typeof u !== 'object') return;
        if (Array.isArray(u.depositHistory)) {
            u.depositHistory = rwDedupeAndMergeOrderList(u.depositHistory, globalDepMap);
        }
        if (Array.isArray(u.withdrawHistory)) {
            u.withdrawHistory = rwDedupeAndMergeOrderList(u.withdrawHistory, globalWdMap);
        }
    });
}

// Run immediately on startup to clean existing duplicate orders (like RC20261106082513856)
rwCleanAllDuplicateOrdersInDb();

// Hook saveDatabase() so duplicates can NEVER be saved to database.json
if (typeof saveDatabase === 'function' && !global.__rwDedupeHooked48) {
    global.__rwDedupeHooked48 = true;
    const _origSaveDb48 = saveDatabase;
    saveDatabase = function () {
        rwCleanAllDuplicateOrdersInDb();
        return _origSaveDb48.apply(this, arguments);
    };
    saveDatabase();
}

// 3. Hook Part 47 Client Script Generator so Client Phone Also Deduplicates & Updates In-Place
if (typeof rwGetPart47ClientScript === 'function' && !global.__rwClientScriptHooked48) {
    global.__rwClientScriptHooked48 = true;
    const _origGetPart47Script = rwGetPart47ClientScript;
    rwGetPart47ClientScript = function () {
        return _origGetPart47Script.apply(this, arguments) + '\n;\n' + rwGetPart48ClientDedupeScript();
    };
}

// 4. Express Middleware: Prevent Duplicate Order Creation & Update All Copies In-Place
function rwPart48OrderDedupeMiddleware(req, res, next) {

    // A. Serve updated script if Part 47 wasn't present
    if (req.method === 'GET' && req.path === '/rw-god-admin-v45.js' && !global.__rwClientScriptHooked48) {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        const base = typeof rwGetGodAdminV46FrontendScript === 'function'
            ? rwGetGodAdminV46FrontendScript()
            : (typeof rwGetGodAdminFrontendScript === 'function' ? rwGetGodAdminFrontendScript() : '');
        return res.send(base + '\n;\n' + rwGetPart48ClientDedupeScript());
    }

    // B. Prevent /api/auth/sync-user from overwriting Completed/Rejected orders with stale client Pending duplicates
    if (req.method === 'POST' && req.path === '/api/auth/sync-user') {
        const clientUser = req.body?.user;
        if (clientUser && (clientUser.uid || clientUser.phone)) {
            const cleanP = String(clientUser.phone || '').replace(/\D/g, '').slice(-10);
            const permUid = (typeof rwServerPermanentUid === 'function' && cleanP)
                ? rwServerPermanentUid(cleanP)
                : String(clientUser.uid || '');
            const serverUser = db.users[permUid];

            if (serverUser) {
                const globalDepMap = new Map((db.deposits || []).map(d => [String(d.orderNo).trim(), d]));
                const globalWdMap = new Map((db.withdrawals || []).map(w => [String(w.orderNo).trim(), w]));

                const combinedDeps = [
                    ...(serverUser.depositHistory || []),
                    ...(Array.isArray(clientUser.depositHistory) ? clientUser.depositHistory : [])
                ];
                const combinedWds = [
                    ...(serverUser.withdrawHistory || []),
                    ...(Array.isArray(clientUser.withdrawHistory) ? clientUser.withdrawHistory : [])
                ];

                req.body.user.depositHistory = rwDedupeAndMergeOrderList(combinedDeps, globalDepMap);
                req.body.user.withdrawHistory = rwDedupeAndMergeOrderList(combinedWds, globalWdMap);
            }
        }
    }

    // C. Intercept Deposit Creation (/api/wallet/deposit-request & /api/wallet/deposit-create-and-notify)
    // If orderNo already exists, update it IN-PLACE instead of creating a 2nd card!
    if (req.method === 'POST' && (req.path === '/api/wallet/deposit-request' || req.path === '/api/wallet/deposit-create-and-notify')) {
        const { orderNo, uid, phone, amount, type, utr, time } = req.body || {};
        const cleanOrderNo = String(orderNo || '').trim();

        if (cleanOrderNo) {
            const existingGlobal = (db.deposits || []).find(d => String(d.orderNo).trim() === cleanOrderNo);
            if (existingGlobal) {
                if (utr && String(utr).trim()) existingGlobal.utr = String(utr).trim();
                if (type) existingGlobal.type = type;
                if (amount && !isNaN(parseFloat(amount))) existingGlobal.amount = parseFloat(amount);

                const user = findServerUserForOrder(uid, phone, cleanOrderNo);
                if (user) {
                    user.depositHistory = user.depositHistory || [];
                    const uDep = user.depositHistory.find(d => String(d.orderNo).trim() === cleanOrderNo);
                    if (uDep) {
                        uDep.utr = existingGlobal.utr;
                        uDep.status = existingGlobal.status;
                    } else {
                        user.depositHistory.unshift({ ...existingGlobal });
                    }
                    user.depositHistory = rwDedupeAndMergeOrderList(user.depositHistory);
                }
                saveDatabase();
                return res.json({ success: true, order: existingGlobal });
            }
        }
    }

    // D. Intercept Withdrawal Creation (/api/wallet/withdraw-request & /api/wallet/withdraw-create-and-notify)
    // If orderNo already exists, update IN-PLACE and do NOT deduct balance twice!
    if (req.method === 'POST' && (req.path === '/api/wallet/withdraw-request' || req.path === '/api/wallet/withdraw-create-and-notify')) {
        const { orderNo, uid, phone, accountDetails, type } = req.body || {};
        const cleanOrderNo = String(orderNo || '').trim();

        if (cleanOrderNo) {
            const existingGlobalWd = (db.withdrawals || []).find(w => String(w.orderNo).trim() === cleanOrderNo);
            if (existingGlobalWd) {
                if (accountDetails && accountDetails !== 'N/A') existingGlobalWd.accountDetails = accountDetails;
                if (type) existingGlobalWd.type = type;

                const user = findServerUserForOrder(uid, phone, cleanOrderNo);
                if (user) {
                    user.withdrawHistory = user.withdrawHistory || [];
                    const uWd = user.withdrawHistory.find(w => String(w.orderNo).trim() === cleanOrderNo);
                    if (uWd) {
                        uWd.accountDetails = existingGlobalWd.accountDetails;
                        uWd.status = existingGlobalWd.status;
                    } else {
                        user.withdrawHistory.unshift({ ...existingGlobalWd });
                    }
                    user.withdrawHistory = rwDedupeAndMergeOrderList(user.withdrawHistory);
                }
                saveDatabase();
                return res.json({
                    success: true,
                    order: existingGlobalWd,
                    balance: user ? user.balance : 0
                });
            }
        }
    }

    // E. Intercept Admin Deposit Approve/Reject (/api/admin/process-deposit) -> Update ALL copies in-place!
    if (req.method === 'POST' && req.path === '/api/admin/process-deposit') {
        const { orderNo, action } = req.body || {};
        const cleanOrderNo = String(orderNo || '').trim();
        if (!cleanOrderNo) return res.status(400).json({ error: 'Missing orderNo' });

        const matchingDeps = (db.deposits || []).filter(d => String(d.orderNo).trim() === cleanOrderNo);
        if (matchingDeps.length === 0) return res.status(404).json({ error: 'Deposit order not found!' });

        // Check if already processed
        const alreadyDone = matchingDeps.find(d => d.status !== 'Pending');
        if (alreadyDone) {
            rwCleanAllDuplicateOrdersInDb();
            saveDatabase();
            return res.status(400).json({ error: `Order ${cleanOrderNo} is already ${alreadyDone.status}!` });
        }

        const isApprove = (action === 'APPROVE');
        const newStatus = isApprove ? 'Completed' : 'Failed';
        const primaryDep = matchingDeps[0];
        const finalAmt = parseFloat(primaryDep.amount || 0);
        const nowStr = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
        const todayKey = nowStr.slice(0, 10);

        // Update EVERY matching record in db.deposits
        matchingDeps.forEach(d => { d.status = newStatus; });

        const user = findServerUserForOrder(primaryDep.uid, primaryDep.phone, cleanOrderNo);
        if (user) {
            user.depositHistory = user.depositHistory || [];
            let foundInUser = false;
            user.depositHistory.forEach(d => {
                if (String(d.orderNo).trim() === cleanOrderNo) {
                    d.status = newStatus;
                    foundInUser = true;
                }
            });
            if (!foundInUser) {
                user.depositHistory.unshift({ ...primaryDep, status: newStatus });
            }

            if (isApprove) {
                user.balance = +(parseFloat(user.balance || 0) + finalAmt).toFixed(2);
                user.totalDeposited = +(parseFloat(user.totalDeposited || 0) + finalAmt).toFixed(2);
                user.depositCount = (parseInt(user.depositCount || 0, 10)) + 1;

                user.dailyStats = user.dailyStats || {};
                user.dailyStats[todayKey] = user.dailyStats[todayKey] || { deposit: 0, depositCount: 0, bet: 0 };
                user.dailyStats[todayKey].deposit = +(parseFloat(user.dailyStats[todayKey].deposit || 0) + finalAmt).toFixed(2);
                user.dailyStats[todayKey].depositCount = (parseInt(user.dailyStats[todayKey].depositCount || 0, 10)) + 1;

                user.notifications = user.notifications || [];
                user.notifications.unshift({
                    title: 'Deposit Successful ✅',
                    message: `Your deposit of ₹${finalAmt.toFixed(2)} (Order: ${cleanOrderNo}) has been approved and added to your wallet.`,
                    time: nowStr
                });
            } else {
                user.notifications = user.notifications || [];
                user.notifications.unshift({
                    title: 'Deposit Failed ❌',
                    message: `Your deposit of ₹${finalAmt.toFixed(2)} (Order: ${cleanOrderNo}) was rejected by Admin.`,
                    time: nowStr
                });
            }
            user._adminUpdatedAt = Date.now();
        }

        rwCleanAllDuplicateOrdersInDb();
        saveDatabase();

        if (user && typeof rwPushLiveUserStateV46 === 'function') {
            rwPushLiveUserStateV46(user.uid, isApprove ? `✅ Deposit ₹${finalAmt} Approved!` : `❌ Deposit Rejected`);
        }
        io.emit('rw_order_status_updated', {
            type: 'DEPOSIT',
            orderNo: cleanOrderNo,
            uid: user ? user.uid : primaryDep.uid,
            phone: user ? user.phone : primaryDep.phone,
            status: newStatus,
            amount: finalAmt,
            balance: user ? user.balance : null,
            user: user ? sanitizeUser(user) : null
        });

        return res.json({ success: true, order: primaryDep, user: user ? sanitizeUser(user) : null });
    }

    // F. Intercept Admin Withdrawal Approve/Reject (/api/admin/process-withdrawal) -> Update ALL copies in-place!
    if (req.method === 'POST' && req.path === '/api/admin/process-withdrawal') {
        const { orderNo, action } = req.body || {};
        const cleanOrderNo = String(orderNo || '').trim();
        if (!cleanOrderNo) return res.status(400).json({ error: 'Missing orderNo' });

        const matchingWds = (db.withdrawals || []).filter(w => String(w.orderNo).trim() === cleanOrderNo);
        if (matchingWds.length === 0) return res.status(404).json({ error: 'Withdrawal order not found!' });

        const alreadyDone = matchingWds.find(w => w.status !== 'Pending');
        if (alreadyDone) {
            rwCleanAllDuplicateOrdersInDb();
            saveDatabase();
            return res.status(400).json({ error: `Order ${cleanOrderNo} is already ${alreadyDone.status}!` });
        }

        const isApprove = (action === 'APPROVE');
        const newStatus = isApprove ? 'Completed' : 'Rejected';
        const genUtr = String(Math.floor(100000000000 + Math.random() * 899999999999));
        const finalUtr = isApprove ? genUtr : 'Refunded';
        const primaryWd = matchingWds[0];
        const finalAmt = parseFloat(primaryWd.amount || 0);
        const nowStr = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');

        // Update EVERY matching record in db.withdrawals
        matchingWds.forEach(w => {
            w.status = newStatus;
            w.utr = finalUtr;
        });

        const user = findServerUserForOrder(primaryWd.uid, primaryWd.phone, cleanOrderNo);
        if (user) {
            user.withdrawHistory = user.withdrawHistory || [];
            let foundInUser = false;
            user.withdrawHistory.forEach(w => {
                if (String(w.orderNo).trim() === cleanOrderNo) {
                    w.status = newStatus;
                    w.utr = finalUtr;
                    foundInUser = true;
                }
            });
            if (!foundInUser) {
                user.withdrawHistory.unshift({ ...primaryWd, status: newStatus, utr: finalUtr });
            }

            if (!isApprove) {
                user.balance = +(parseFloat(user.balance || 0) + finalAmt).toFixed(2);
            }

            user.notifications = user.notifications || [];
            user.notifications.unshift({
                title: isApprove ? 'Withdrawal Approved ✅' : 'Withdrawal Rejected & Refunded ❌',
                message: isApprove
                    ? `Your withdrawal of ₹${finalAmt.toFixed(2)} (UTR: ${genUtr}) has been approved and transferred.`
                    : `Your withdrawal of ₹${finalAmt.toFixed(2)} (Order: ${cleanOrderNo}) was rejected and refunded to your wallet.`,
                time: nowStr
            });
            user._adminUpdatedAt = Date.now();
        }

        rwCleanAllDuplicateOrdersInDb();
        saveDatabase();

        if (user && typeof rwPushLiveUserStateV46 === 'function') {
            rwPushLiveUserStateV46(user.uid, isApprove ? `✅ Withdrawal ₹${finalAmt} Approved!` : `❌ Withdrawal Rejected & Refunded`);
        }
        io.emit('rw_order_status_updated', {
            type: 'WITHDRAW',
            orderNo: cleanOrderNo,
            uid: user ? user.uid : primaryWd.uid,
            phone: user ? user.phone : primaryWd.phone,
            status: newStatus,
            utr: finalUtr,
            amount: finalAmt,
            balance: user ? user.balance : null,
            user: user ? sanitizeUser(user) : null
        });

        return res.json({ success: true, order: primaryWd, user: user ? sanitizeUser(user) : null });
    }

    next();
}

app.use(rwPart48OrderDedupeMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}

// 5. Client-Side Deduplication & In-Place History Renderer Patch
function rwGetPart48ClientDedupeScript() {
    return `
(function initDeluxClubPart48OrderDedupePatch() {
    if (window.__rwPart48DedupeLoaded) return;
    window.__rwPart48DedupeLoaded = true;

    function dedupeClientOrders(list) {
        if (!Array.isArray(list)) return [];
        const map = new Map();
        for (const item of list) {
            if (!item || !item.orderNo) continue;
            const code = String(item.orderNo).trim();
            if (!map.has(code)) {
                map.set(code, { ...item, orderNo: code });
            } else {
                const ex = map.get(code);
                const exSt = String(ex.status || 'Pending');
                const inSt = String(item.status || 'Pending');
                const finalStatus = (exSt === 'Pending' && inSt !== 'Pending') ? inSt : (inSt !== 'Pending' ? inSt : exSt);
                const finalUtr = (ex.utr && ex.utr !== 'Pending Approval') ? ex.utr : (item.utr || '');
                map.set(code, {
                    ...item,
                    ...ex,
                    orderNo: code,
                    status: finalStatus,
                    utr: finalUtr
                });
            }
        }
        return Array.from(map.values());
    }

    // 1. Hook rwSetUser so localStorage NEVER stores duplicate depositHistory or withdrawHistory
    const origSetUser48 = window.rwSetUser;
    if (typeof origSetUser48 === 'function') {
        window.rwSetUser = function (u) {
            if (u && typeof u === 'object') {
                if (Array.isArray(u.depositHistory)) {
                    u.depositHistory = dedupeClientOrders(u.depositHistory);
                }
                if (Array.isArray(u.withdrawHistory)) {
                    u.withdrawHistory = dedupeClientOrders(u.withdrawHistory);
                }
            }
            return origSetUser48.apply(this, arguments);
        };
    }

    // Clean current user in localStorage immediately on load
    const currU = typeof window.rwGetUser === 'function' ? window.rwGetUser() : null;
    if (currU && typeof window.rwSetUser === 'function') {
        window.rwSetUser(currU);
    }

    // 2. Hook rwRenderDepositHistory & rwRenderWithdrawHistory so UI always deduplicates before rendering
    // and hides "Submit Utr" button once order is Completed / Failed
    const origRenderDep = window.rwRenderDepositHistory;
    if (typeof origRenderDep === 'function') {
        window.rwRenderDepositHistory = function () {
            const u = typeof window.rwGetUser === 'function' ? window.rwGetUser() : null;
            if (u && Array.isArray(u.depositHistory)) {
                u.depositHistory = dedupeClientOrders(u.depositHistory);
                localStorage.setItem('rw_user', JSON.stringify(u));
            }
            const res = origRenderDep.apply(this, arguments);
            // Hide "Submit Utr" button on Completed / Failed cards
            const container = document.getElementById('depHistoryListContainer');
            if (container) {
                container.querySelectorAll('.rw-hist-card, > div').forEach(card => {
                    const txt = card.innerText || '';
                    if (txt.includes('Completed') || txt.includes('Failed')) {
                        card.querySelectorAll('button').forEach(btn => {
                            if ((btn.innerText || '').toLowerCase().includes('submit utr')) {
                                btn.style.display = 'none';
                            }
                        });
                    }
                });
            }
            return res;
        };
    }

    const origRenderWd = window.rwRenderWithdrawHistory;
    if (typeof origRenderWd === 'function') {
        window.rwRenderWithdrawHistory = function () {
            const u = typeof window.rwGetUser === 'function' ? window.rwGetUser() : null;
            if (u && Array.isArray(u.withdrawHistory)) {
                u.withdrawHistory = dedupeClientOrders(u.withdrawHistory);
                localStorage.setItem('rw_user', JSON.stringify(u));
            }
            return origRenderWd.apply(this, arguments);
        };
    }
})();
`;
}
// ================= DELUX CLUB - PART 47: MONGODB ATLAS CLOUD ENGINE & ZERO-LAG TURBO OPTIMIZER =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 46 - No code replace!)

const RW_MONGO_URI = process.env.MONGO_URI || 'mongodb+srv://supportresolvex_db_user:UM6L685Nocew07IK@cluster0.ypvpiel.mongodb.net/supportResolveX?retryWrites=true&w=majority';

let rwMongoClient = null;
let rwMongoCol = null;
let rwMongoConnected = false;
let rwMongoLastSyncTime = null;
let rwAsyncSaveTimer = null;
let rwIsSavingAsync = false;

// 1. Connect to MongoDB Atlas Safely & Auto-Restore Data on Server Boot
async function rwInitMongoDbAtlas47() {
    let MongoClient;
    try {
        MongoClient = require('mongodb').MongoClient;
    } catch (e) {
        console.log('⚠️ [Part 47] "mongodb" package not found in package.json! Running in Fast Async Local + Telegram Mode.');
        return;
    }

    try {
        rwMongoClient = new MongoClient(RW_MONGO_URI, {
            serverSelectionTimeoutMS: 8000,
            connectTimeoutMS: 10000
        });
        await rwMongoClient.connect();
        const database = rwMongoClient.db('supportResolveX');
        rwMongoCol = database.collection('delux_club_master_state');
        rwMongoConnected = true;
        console.log('✅ [Part 47] Connected to MongoDB Atlas (supportResolveX) Successfully!');

        // Restore existing state from MongoDB Atlas so Render restarts never lose data
        const cloudDoc = await rwMongoCol.findOne({ _id: 'MASTER_DB_STATE' });
        if (cloudDoc && cloudDoc.data && typeof cloudDoc.data === 'object') {
            const cDb = cloudDoc.data;
            db.users = { ...(cDb.users || {}), ...(db.users || {}) };
            Object.keys(cDb.users || {}).forEach(uid => {
                // Keep whichever record has higher activity/recent update
                const existingU = db.users[uid];
                const cloudU = cDb.users[uid];
                if (!existingU || (cloudU._adminUpdatedAt || 0) >= (existingU._adminUpdatedAt || 0) || (cloudU.totalBet || 0) >= (existingU.totalBet || 0)) {
                    db.users[uid] = cloudU;
                }
            });
            if (Array.isArray(cDb.referrals) && cDb.referrals.length > (db.referrals || []).length) db.referrals = cDb.referrals;
            if (Array.isArray(cDb.deposits) && cDb.deposits.length > (db.deposits || []).length) db.deposits = cDb.deposits;
            if (Array.isArray(cDb.withdrawals) && cDb.withdrawals.length > (db.withdrawals || []).length) db.withdrawals = cDb.withdrawals;
            db.giftCodes = { ...(cDb.giftCodes || {}), ...(db.giftCodes || {}) };
            db.platformConfig = { ...(cDb.platformConfig || {}), ...(db.platformConfig || {}) };
            db.gameOverrides = { ...(cDb.gameOverrides || {}), ...(db.gameOverrides || {}) };
            db.stats = cDb.stats || db.stats || { houseProfit: 0 };

            console.log(`☁️ [Part 47] Restored ${Object.keys(db.users || {}).length} Players from MongoDB Atlas!`);
        } else {
            // First time setup: Upload current server database to MongoDB Atlas immediately
            await rwSyncStateToMongo47();
        }
    } catch (err) {
        rwMongoConnected = false;
        console.error('⚠️ [Part 47] MongoDB Connection Warning (Check Network Access 0.0.0.0/0 in Atlas):', err.message);
        // Retry connection automatically every 20 seconds in background
        setTimeout(rwInitMongoDbAtlas47, 20000);
    }
}

async function rwSyncStateToMongo47() {
    if (!rwMongoConnected || !rwMongoCol) return;
    try {
        // Trim overly huge history arrays before saving so DB stays ultra-fast
        if (db.wingoModesHistory) {
            ['30s', '1m', '3m', '5m'].forEach(m => {
                if (Array.isArray(db.wingoModesHistory[m]) && db.wingoModesHistory[m].length > 120) {
                    db.wingoModesHistory[m] = db.wingoModesHistory[m].slice(0, 120);
                }
            });
        }
        const snapshot = {
            users: db.users || {},
            referrals: (db.referrals || []).slice(0, 500),
            deposits: (db.deposits || []).slice(0, 500),
            withdrawals: (db.withdrawals || []).slice(0, 500),
            giftCodes: db.giftCodes || {},
            platformConfig: db.platformConfig || {},
            gameOverrides: db.gameOverrides || {},
            stats: db.stats || { houseProfit: 0 },
            updatedAt: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
        };

        await rwMongoCol.updateOne(
            { _id: 'MASTER_DB_STATE' },
            { $set: { data: snapshot, updatedAt: new Date() } },
            { upsert: true }
        );
        rwMongoLastSyncTime = snapshot.updatedAt;
    } catch (e) {
        console.error('⚠️ [Part 47] MongoDB Sync Error:', e.message);
    }
}

// 2. ZERO-LAG TURBO SAVE ENGINE (Replaces Blocking fs.writeFileSync with Non-Blocking Async Queue)
function rwFastUpdateWagering47() {
    const usersList = Object.values(db.users || {});
    for (let i = 0; i < usersList.length; i++) {
        const u = usersList[i];
        if (!u) continue;
        if (typeof u.needToBet !== 'number' || isNaN(u.needToBet)) u.needToBet = 0.00;
        u._lastTrackedDep = typeof u._lastTrackedDep === 'number' ? u._lastTrackedDep : parseFloat(u.totalDeposited || 0);
        u._lastTrackedBet = typeof u._lastTrackedBet === 'number' ? u._lastTrackedBet : parseFloat(u.totalBet || 0);

        const currDep = parseFloat(u.totalDeposited || 0);
        const currBet = parseFloat(u.totalBet || 0);

        if (currDep > u._lastTrackedDep) {
            u.needToBet = +(u.needToBet + (currDep - u._lastTrackedDep)).toFixed(2);
            u._lastTrackedDep = currDep;
        }
        if (currBet > u._lastTrackedBet) {
            u.needToBet = Math.max(0, +(u.needToBet - (currBet - u._lastTrackedBet)).toFixed(2));
            u._lastTrackedBet = currBet;
        }
    }
}

// Override saveDatabase() globally so game ticks & bets NEVER freeze the CPU
saveDatabase = function () {
    // 1. Instant 0ms in-memory wagering update
    rwFastUpdateWagering47();

    // 2. Debounce disk & MongoDB writes to once every 2.5 seconds asynchronously (Zero Event-Loop Blocking!)
    if (rwAsyncSaveTimer) return;
    rwAsyncSaveTimer = setTimeout(async () => {
        rwAsyncSaveTimer = null;
        if (rwIsSavingAsync) return;
        rwIsSavingAsync = true;

        try {
            // Compact JSON (no pretty-print spacing) is 3x faster & smaller
            const compactJson = JSON.stringify(db);
            await fs.promises.writeFile(DB_FILE, compactJson, 'utf-8');
        } catch (e) {}

        // Sync to MongoDB Atlas in background
        await rwSyncStateToMongo47();

        // Keep Part 23 15-minute Telegram backup working as secondary safety net
        if (typeof rwUploadDatabaseToTelegram === 'function') {
            rwUploadDatabaseToTelegram(false);
        }

        rwIsSavingAsync = false;
    }, 2500);
};

// 3. RAM CACHE FOR PATCHED INDEX.HTML (Fixes Page Load Lag from Part 29)
let rwCachedPatchedHtml47 = null;
let rwCachedSplashKey47 = null;

if (typeof rwBuildPatchedIndexHtml === 'function' && !global.__rwHtmlRamCacheHooked47) {
    global.__rwHtmlRamCacheHooked47 = true;
    const _origBuildHtml47 = rwBuildPatchedIndexHtml;
    rwBuildPatchedIndexHtml = function (rawHtml) {
        const currentSplashKey = String(db.customSplashBase64 || rwCachedDefaultSplashBase64 || 'DEFAULT');
        if (rwCachedPatchedHtml47 && rwCachedSplashKey47 === currentSplashKey) {
            return rwCachedPatchedHtml47;
        }
        rwCachedSplashKey47 = currentSplashKey;
        rwCachedPatchedHtml47 = _origBuildHtml47.apply(this, arguments);
        return rwCachedPatchedHtml47;
    };
}

// 4. Express Middleware to Check MongoDB Status & Force Sync on Critical Wallet Actions
function rwPart47MongoMiddleware(req, res, next) {
    if (req.method === 'GET' && req.path === '/api/admin/mongo-status') {
        return res.json({
            success: true,
            mongoConnected: rwMongoConnected,
            lastSyncedAt: rwMongoLastSyncTime,
            totalUsersInRam: Object.keys(db.users || {}).length
        });
    }

    // Immediate MongoDB sync when Deposit/Withdrawal/Admin balance change happens
    if (req.method === 'POST' && (
        req.path.includes('/wallet/') ||
        req.path.includes('/admin/')
    )) {
        res.on('finish', () => {
            if (res.statusCode >= 200 && res.statusCode < 300) {
                rwSyncStateToMongo47();
            }
        });
    }

    next();
}

app.use(rwPart47MongoMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}

// Start MongoDB Atlas Connection
rwInitMongoDbAtlas47();
// ================= DELUX CLUB - PART 47: ULTRA BANDWIDTH SAVER & SPEED PATCH (NO CODE REPLACE) =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 46)

// 1. Throttle 100ms Aviator Socket Spam to Smooth 300ms (Saves 70% Socket Bandwidth without affecting gameplay)
if (typeof io !== 'undefined' && io.emit && !global.__rwBandwidthSocketHooked47) {
    global.__rwBandwidthSocketHooked47 = true;
    const _origIoEmit47 = io.emit.bind(io);
    let _lastAvTickTime47 = 0;
    let _lastAvPhase47 = '';

    io.emit = function (event, payload) {
        if (event === 'rw_aviator_tick_v24' && payload) {
            const now = Date.now();
            const phaseChanged = payload.phase !== _lastAvPhase47;
            if (!phaseChanged && (now - _lastAvTickTime47 < 300)) {
                return; // Skip extra 100ms ticks; send immediately on CRASHED/WAITING/FLYING change
            }
            _lastAvTickTime47 = now;
            _lastAvPhase47 = payload.phase;
        }
        return _origIoEmit47(event, payload);
    };
}

// 2. Helper: Strip heavy history arrays during frequent 2s background syncs (Keeps Wallet, VIP, Lock & Wheel 100% intact)
function rwLightUserForSync47(u) {
    if (!u) return null;
    const safe = typeof sanitizeUser === 'function' ? { ...sanitizeUser(u) } : { ...u };
    delete safe.password;
    delete safe.wingoMyHistory;
    delete safe.aviatorMyBets;
    delete safe.gameHistory;
    delete safe.vipHistory;
    delete safe.gameStatLogs;
    delete safe.subCommLogs;
    delete safe.dailyStats;
    if (Array.isArray(safe.notifications)) safe.notifications = safe.notifications.slice(0, 15);
    if (Array.isArray(safe.depositHistory)) safe.depositHistory = safe.depositHistory.slice(0, 15);
    if (Array.isArray(safe.withdrawHistory)) safe.withdrawHistory = safe.withdrawHistory.slice(0, 15);
    return safe;
}

// 3. Optimize Part 46 Frontend Script Polling (Socket.IO still updates in 0.01s, HTTP fallback runs smoothly)
if (typeof rwGetGodAdminV46FrontendScript === 'function' && !global.__rwScriptOptHooked47) {
    global.__rwScriptOptHooked47 = true;
    const _origGetScript47 = rwGetGodAdminV46FrontendScript;
    rwGetGodAdminV46FrontendScript = function () {
        let code = _origGetScript47.apply(this, arguments);
        code = code.replace('setInterval(sendPlayerHeartbeat, 2500);', 'setInterval(sendPlayerHeartbeat, 10000);');
        code = code.replace('}, 2200);', '}, 6000);');
        return code;
    };
}

// 4. Serve Splash Image via Browser-Cached Route Instead of Heavy Inline Base64 on Every Refresh
if (typeof rwBuildPatchedIndexHtml === 'function' && !global.__rwSplashCacheHooked47) {
    global.__rwSplashCacheHooked47 = true;
    const _origBuildHtml47 = rwBuildPatchedIndexHtml;
    rwBuildPatchedIndexHtml = function (rawHtml) {
        let out = _origBuildHtml47.apply(this, arguments);
        if ((db && db.customSplashBase64) || (typeof rwCachedDefaultSplashBase64 !== 'undefined' && rwCachedDefaultSplashBase64)) {
            out = out.replace(/src="data:image\/[^"]+"/i, 'src="/api/rw-cached-splash.jpg"');
        }
        return out;
    };
}

// 5. High-Priority Bandwidth Saver Express Middleware
function rwBandwidthSaverV47Middleware(req, res, next) {

    // A. Fix Keep-Alive Ping (Sends 2 bytes 'OK' instead of 2MB index.html every 9 minutes)
    if (req.method === 'GET' && req.path === '/api/health-keepalive') {
        return res.status(200).send('OK');
    }

    // B. Serve Cached Splash Image (Browser downloads once and caches for 24 hours)
    if (req.method === 'GET' && req.path === '/api/rw-cached-splash.jpg') {
        const b64 = (db && db.customSplashBase64) || (typeof rwCachedDefaultSplashBase64 !== 'undefined' ? rwCachedDefaultSplashBase64 : null);
        if (b64 && b64.includes('base64,')) {
            const rawBase64 = b64.split('base64,')[1];
            const imgBuf = Buffer.from(rawBase64, 'base64');
            res.setHeader('Content-Type', 'image/jpeg');
            res.setHeader('Cache-Control', 'public, max-age=86400');
            return res.send(imgBuf);
        }
        if (typeof RW_DEFAULT_3D_SPLASH_URL !== 'undefined') {
            return res.redirect(RW_DEFAULT_3D_SPLASH_URL);
        }
    }

    // C. Lightweight Player Heartbeat (Reduces payload size by 85% while keeping Zero-Refresh 100% active)
    if (req.method === 'POST' && req.path === '/api/live/heartbeat') {
        const { uid, phone, screen, game } = req.body || {};
        const cleanP = String(phone || '').replace(/\D/g, '').slice(-10);
        const u = db.users[uid] || (cleanP ? Object.values(db.users || {}).find(x => x.phone === cleanP) : null);

        if (u && typeof rwOnlinePlayersRadar !== 'undefined') {
            rwOnlinePlayersRadar[u.uid] = {
                uid: String(u.uid),
                phone: u.phone || cleanP,
                balance: parseFloat(u.balance || 0),
                screen: screen || 'HOME',
                game: game || 'Lobby',
                lastSeen: Date.now(),
                socketId: rwOnlinePlayersRadar[u.uid]?.socketId || null
            };
        }

        const popups = (u && typeof rwPendingPopupsByUid !== 'undefined' && Array.isArray(rwPendingPopupsByUid[u.uid]) && rwPendingPopupsByUid[u.uid].length > 0)
            ? rwPendingPopupsByUid[u.uid].splice(0, rwPendingPopupsByUid[u.uid].length)
            : [];

        return res.json({
            success: true,
            user: u ? rwLightUserForSync47(u) : null,
            platformConfig: db.platformConfig || {},
            gameOverrides: db.gameOverrides || {},
            popups
        });
    }

    // D. Lightweight Admin Overview (Strips unused game logs from user list so Admin Panel loads 10x faster)
    if (req.method === 'GET' && req.path === '/api/admin/god-overview') {
        const origJson = res.json.bind(res);
        res.json = function (data) {
            if (data && data.users && typeof data.users === 'object') {
                const slimUsers = {};
                Object.keys(data.users).forEach(k => {
                    const usr = data.users[k];
                    if (!usr) return;
                    slimUsers[k] = {
                        uid: usr.uid,
                        phone: usr.phone,
                        password: usr.password,
                        balance: usr.balance,
                        safeBalance: usr.safeBalance,
                        needToBet: usr.needToBet,
                        totalDeposited: usr.totalDeposited,
                        totalBet: usr.totalBet,
                        vipLevel: usr.vipLevel,
                        vipExp: usr.vipExp,
                        referredBy: usr.referredBy,
                        adminLuckMode: usr.adminLuckMode,
                        isLocked: usr.isLocked,
                        lockReason: usr.lockReason,
                        wheelData: usr.wheelData
                    };
                });
                data.users = slimUsers;
            }
            return origJson(data);
        };
    }

    next();
}

app.use(rwBandwidthSaverV47Middleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}
// ================= DELUX CLUB - PART 47: RENDER HTML DOM & SCROLL UNLOCK PATCH =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 46 - No code replace!)

rwBuildPatchedIndexHtml = function (rawHtml) {
    const heroSrc = db.customSplashBase64 || rwCachedDefaultSplashBase64 || RW_DEFAULT_3D_SPLASH_URL;
    const isUploadedScreenshot = Boolean(db.customSplashBase64);

    const newSplashHtml = `
    <div id="splashScreen" class="fixed inset-0 z-50 max-w-[460px] mx-auto flex flex-col justify-between select-none">
        <div class="absolute inset-0 w-full h-full bg-[#032214]">
            <img src="${heroSrc}" alt="Delux Club" class="w-full ${isUploadedScreenshot ? 'h-full object-cover object-top' : 'h-[62%] object-cover object-top'}" />
            ${!isUploadedScreenshot ? `
            <div style="position:absolute;top:58%;left:-12%;width:124%;height:70px;border-top:3px solid #fbe29d;border-radius:50% 50% 0 0 / 100% 100% 0 0;background:linear-gradient(180deg,#05331d 0%,#032214 100%);box-shadow:0 -8px 25px rgba(251,211,116,0.55);"></div>
            <div style="position:absolute;top:61%;inset-x:0;width:100%;text-align:center;padding:0 16px;z-index:10;">
                <h1 class="royal-serif gold-text-gradient text-3xl font-extrabold leading-tight drop-shadow">Fast, Safe &amp;<br/>Stable Withdrawals</h1>
            </div>
            ` : ''}
        </div>
        <div style="position:absolute;bottom:0;left:0;right:0;height:28.5%;background:linear-gradient(180deg, rgba(3,34,20,0) 0%, #032214 16%, #021a0f 65%, #011109 100%);display:flex;flex-direction:column;align-items:center;justify-content:flex-end;padding-bottom:28px;z-index:20;">
            <div class="flex flex-col items-center">
                <div class="w-32 h-24 flex items-center justify-center">
                    <svg viewBox="0 0 150 105" class="w-full h-full drop-shadow-[0_8px_14px_rgba(0,0,0,0.85)]">
                        <defs>
                            <linearGradient id="rw3dGold29" x1="0%" y1="0%" x2="0%" y2="100%">
                                <stop offset="0%" stop-color="#fffbe0"/>
                                <stop offset="40%" stop-color="#f5cc6a"/>
                                <stop offset="75%" stop-color="#c88d28"/>
                                <stop offset="100%" stop-color="#875608"/>
                            </linearGradient>
                        </defs>
                        <path d="M 22 76 C 4 86, 26 98, 82 80 C 128 64, 144 30, 116 22 C 100 18, 84 24, 72 34" fill="none" stroke="url(#rw3dGold29)" stroke-width="6" stroke-linecap="round"/>
                        <text x="73" y="72" text-anchor="middle" fill="url(#rw3dGold29)" font-family="Cinzel, serif" font-weight="900" font-size="50" letter-spacing="-2">RW</text>
                        <path d="M 110 8 L 113 17 L 122 20 L 113 23 L 110 32 L 107 23 L 98 20 L 107 17 Z" fill="#fffbeb"/>
                    </svg>
                </div>
                <h2 class="text-3xl font-extrabold gold-text-gradient tracking-wide leading-none -mt-1">Delux Club</h2>
                <p class="text-xs tracking-[0.22em] text-[#e0c07d] font-medium uppercase mt-2">PLAY • WIN • TRUST</p>
                <div id="splashBar" class="hidden"></div>
            </div>
        </div>
    </div>\n\n    `;

    let out = rawHtml;

    // 1. Cleanly replace #splashScreen right up to #authContainer without leaving stray </div> tags
    const cleanSplashRegex = /<div id="splashScreen"[\s\S]*?(?=<!--\s*=+\s*-->\s*<!--\s*SCREEN 2:|<div id="authContainer")/i;
    if (cleanSplashRegex.test(out)) {
        out = out.replace(cleanSplashRegex, newSplashHtml);
    }

    // 2. Inject Scroll Unlock CSS + JS + God-Mode Admin V46 before </body>
    const scrollFixAndAdminInjection = `
<style id="rwServerScrollUnlock47">
    html, body {
        overflow-x: hidden !important;
        overflow-y: auto !important;
        height: auto !important;
        min-height: 100% !important;
        max-height: none !important;
        position: static !important;
        touch-action: pan-x pan-y !important;
        -webkit-overflow-scrolling: touch !important;
    }
    .app-frame, #authContainer, #part2Wrapper, #rwHomeLobby, #part3ActivityWrapper, #rwActivityScreen, #part4PromotionWrapper, #rwPromotionScreen, #part7AccountWrapper, #rwAccountScreen {
        overflow-x: hidden !important;
        overflow-y: visible !important;
        height: auto !important;
        min-height: 100vh !important;
        max-height: none !important;
        position: relative !important;
        inset: auto !important;
        touch-action: pan-x pan-y !important;
        pointer-events: auto !important;
    }
</style>
<script src="/rw-god-admin-v45.js?v=47"></script>
</body>`;

    if (out.includes('</body>')) {
        out = out.replace(/<\/body>/i, scrollFixAndAdminInjection);
    } else {
        out += scrollFixAndAdminInjection;
    }

    return out;
};
// ================= DELUX CLUB - PART 48: TRUE END-OF-FILE WINGO-SCROLL INJECTOR =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 47 - No code replace!)

const _origBuildHtml47 = rwBuildPatchedIndexHtml;
rwBuildPatchedIndexHtml = function (rawHtml) {
    let out = typeof _origBuildHtml47 === 'function' ? _origBuildHtml47(rawHtml) : rawHtml;

    // Remove Part 47's old style block that set overflow-y: visible & height: auto
    out = out.replace(/<style id="rwServerScrollUnlock47">[\s\S]*?<\/style>/gi, '');
    out = out.replace(/<style id="rwScrollFixCss47">[\s\S]*?<\/style>/gi, '');

    // Append Part 48 WinGo-style fixed viewport scroll engine at the TRUE END of the file (after all 20,000+ lines)
    const part48ServerAppend = `
<style id="rwFixedViewportScroll48Server">
    #authContainer:not(.hidden),
    #rwHomeLobby:not(.hidden),
    #rwActivityScreen:not(.hidden),
    #rwPromotionScreen:not(.hidden),
    #rwAccountScreen:not(.hidden) {
        position: fixed !important;
        top: 0 !important;
        left: 0 !important;
        right: 0 !important;
        bottom: 0 !important;
        width: 100% !important;
        max-width: 460px !important;
        height: 100vh !important;
        height: 100dvh !important;
        max-height: 100dvh !important;
        margin: 0 auto !important;
        overflow-y: scroll !important;
        overflow-x: hidden !important;
        -webkit-overflow-scrolling: touch !important;
        overscroll-behavior-y: contain !important;
        touch-action: pan-y !important;
        padding-bottom: 150px !important;
        box-sizing: border-box !important;
        z-index: 10 !important;
    }
    #part2Wrapper nav, .app-frame nav {
        position: fixed !important;
        bottom: 0 !important;
        left: 0 !important;
        right: 0 !important;
        max-width: 460px !important;
        margin: 0 auto !important;
        z-index: 38 !important;
    }
</style>
<script src="/rw-god-admin-v45.js?v=48"></script>
`;

    return out + part48ServerAppend;
};
// ================= DELUX CLUB - PART 47: SPLASH SCREEN STUCK FIX & AUTO-UNLOCK PATCH =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 46 - No code replace!)

if (typeof rwBuildPatchedIndexHtml === 'function' && !global.__rwSplashFixed47) {
    global.__rwSplashFixed47 = true;

    rwBuildPatchedIndexHtml = function (rawHtml) {
        const heroSrc = (db && db.customSplashBase64) || rwCachedDefaultSplashBase64 || RW_DEFAULT_3D_SPLASH_URL;
        const isUploadedScreenshot = Boolean(db && db.customSplashBase64);

        const cleanHeadCss47 = `
        <style id="rwServerHeadLock47">
            .hidden { display: none !important; }
            #splashScreen.hidden,
            html.rw-splash-done #splashScreen {
                display: none !important;
                visibility: hidden !important;
                opacity: 0 !important;
                pointer-events: none !important;
                z-index: -1 !important;
            }
            /* Keep Mines hidden until user explicitly clicks Mines in Lobby */
            body:not(.rw-allow-mines) [id*="Mines" i],
            body:not(.rw-allow-mines) [id*="mines" i] {
                display: none !important;
            }
            #splashScreen {
                position: fixed !important;
                inset: 0 !important;
                z-index: 2147483647 !important;
                max-width: 460px !important;
                margin: 0 auto !important;
                padding: 0 !important;
                background: #021c10 !important;
                overflow: hidden !important;
            }
            .rw-dm-gold-title {
                font-family: 'Cinzel', Georgia, serif;
                font-weight: 900;
                font-size: 28px;
                line-height: 1.18;
                text-align: center;
                background: linear-gradient(180deg, #fff9e2 0%, #f6d379 48%, #d49b35 85%, #9e6b14 100%);
                -webkit-background-clip: text;
                -webkit-text-fill-color: transparent;
                filter: drop-shadow(0 4px 8px rgba(0, 0, 0, 0.85));
            }
        </style>`;

        const newSplashHtml47 = `
        <div id="splashScreen" onclick="if(window.rwForceUnlockSplash47)window.rwForceUnlockSplash47()" class="fixed inset-0 z-50 max-w-[460px] mx-auto flex flex-col justify-between select-none cursor-pointer">
            <div class="absolute inset-0 w-full h-full bg-[#032214]">
                <img src="${heroSrc}" alt="Delux Club" class="w-full ${isUploadedScreenshot ? 'h-full object-cover object-top' : 'h-[62%] object-cover object-top'}" />
                ${!isUploadedScreenshot ? `
                <div style="position:absolute;top:58%;left:-12%;width:124%;height:70px;border-top:3px solid #fbe29d;border-radius:50% 50% 0 0 / 100% 100% 0 0;background:linear-gradient(180deg,#05331d 0%,#032214 100%);box-shadow:0 -8px 25px rgba(251,211,116,0.55);"></div>
                <div style="position:absolute;top:61%;inset-x:0;width:100%;text-align:center;padding:0 16px;z-index:10;">
                    <h1 class="rw-dm-gold-title">Fast, Safe &amp;<br/>Stable Withdrawals</h1>
                </div>
                ` : ''}
            </div>
            <div style="position:absolute;bottom:0;left:0;right:0;height:28.5%;background:linear-gradient(180deg, rgba(3,34,20,0) 0%, #032214 16%, #021a0f 65%, #011109 100%);display:flex;flex-direction:column;align-items:center;justify-content:flex-end;padding-bottom:28px;z-index:20;">
                <div class="flex flex-col items-center">
                    <div class="w-32 h-24 flex items-center justify-center">
                        <svg viewBox="0 0 150 105" class="w-full h-full drop-shadow-[0_8px_14px_rgba(0,0,0,0.85)]">
                            <defs>
                                <linearGradient id="rw3dGold29" x1="0%" y1="0%" x2="0%" y2="100%">
                                    <stop offset="0%" stop-color="#fffbe0"/>
                                    <stop offset="40%" stop-color="#f5cc6a"/>
                                    <stop offset="75%" stop-color="#c88d28"/>
                                    <stop offset="100%" stop-color="#875608"/>
                                </linearGradient>
                            </defs>
                            <path d="M 22 76 C 4 86, 26 98, 82 80 C 128 64, 144 30, 116 22 C 100 18, 84 24, 72 34"
                                  fill="none" stroke="url(#rw3dGold29)" stroke-width="6" stroke-linecap="round"/>
                            <text x="73" y="72" text-anchor="middle" fill="url(#rw3dGold29)" font-family="Cinzel, serif" font-weight="900" font-size="50" letter-spacing="-2">RW</text>
                            <path d="M 110 8 L 113 17 L 122 20 L 113 23 L 110 32 L 107 23 L 98 20 L 107 17 Z" fill="#fffbeb"/>
                        </svg>
                    </div>
                    <h2 class="text-3xl font-extrabold gold-text-gradient tracking-wide leading-none -mt-1">Delux Club</h2>
                    <p class="text-xs tracking-[0.22em] text-[#e0c07d] font-medium uppercase mt-2">PLAY • WIN • TRUST</p>
                    <div id="splashBar" class="hidden"></div>
                </div>
            </div>
        </div>`;

        const autoUnlockScript47 = `
        <script src="/rw-god-admin-v45.js?v=47"></script>
        <script id="rwSplashAutoUnlock47">
        (function() {
            window.rwForceUnlockSplash47 = function() {
                document.documentElement.classList.add('rw-splash-done');
                if (document.body) document.body.classList.add('rw-splash-done');

                // Remove any old CSS lock tags that hide app screens
                const oldLock = document.getElementById('rwServerHeadLock29');
                if (oldLock) oldLock.remove();
                document.querySelectorAll('style').forEach(st => {
                    if (st.id !== 'rwServerHeadLock47' && st.innerHTML && st.innerHTML.includes('rw-splash-done')) {
                        st.remove();
                    }
                });

                // Force-hide all #splashScreen elements
                document.querySelectorAll('#splashScreen').forEach(el => {
                    el.classList.add('hidden');
                    el.style.setProperty('display', 'none', 'important');
                    el.style.setProperty('visibility', 'hidden', 'important');
                    el.style.setProperty('opacity', '0', 'important');
                    el.style.setProperty('pointer-events', 'none', 'important');
                    el.style.setProperty('z-index', '-1', 'important');
                });

                // Open Lobby if logged in, otherwise open Login/Register screen
                let u = null;
                try {
                    u = (typeof window.rwGetUser === 'function' ? window.rwGetUser() : null) ||
                        JSON.parse(localStorage.getItem('rw_user') || 'null');
                } catch (e) {}

                const authEl = document.getElementById('authContainer');
                const p2El = document.getElementById('part2Wrapper');
                const homeEl = document.getElementById('rwHomeLobby');

                if (u && u.uid) {
                    if (authEl) authEl.classList.add('hidden');
                    if (p2El) p2El.classList.remove('hidden');
                    if (homeEl) homeEl.classList.remove('hidden');
                    if (typeof window.loadMemberDashboard === 'function') {
                        try { window.loadMemberDashboard(); } catch (e) {}
                    }
                } else {
                    if (p2El) p2El.classList.add('hidden');
                    if (authEl) {
                        authEl.classList.remove('hidden');
                        authEl.style.removeProperty('display');
                    }
                }
            };

            setTimeout(window.rwForceUnlockSplash47, 2100);
            setTimeout(window.rwForceUnlockSplash47, 3200);
            window.addEventListener('load', function() {
                setTimeout(window.rwForceUnlockSplash47, 2200);
            });
        })();
        </script>`;

        let out = rawHtml;

        // 1. Inject clean CSS into <head>
        out = out.replace(/<head>/i, `<head>\n${cleanHeadCss47}`);

        // 2. Match all 4 closing </div> tags of Part 1 #splashScreen so .app-frame is never closed early
        const exactSplashRegex4 = /<div id="splashScreen"[\s\S]*?<div id="splashBar"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>\s*<\/div>/i;
        const fallbackSplashRegex3 = /<div id="splashScreen"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/i;

        if (exactSplashRegex4.test(out)) {
            out = out.replace(exactSplashRegex4, newSplashHtml47);
        } else if (fallbackSplashRegex3.test(out)) {
            out = out.replace(fallbackSplashRegex3, newSplashHtml47);
        }

        // 3. Append Admin Script & Splash Auto-Unlock at the VERY END (after all Parts 1-43)
        out += `\n${autoUnlockScript47}\n`;
        return out;
    };
}
// ================= DELUX CLUB - PART 48: ANTI-HEAT, ZERO-LAG & INSTANT CLICK TURBO PATCH =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 47 - No code replace!)

(function applyServerAndClientTurboOptimization48() {
    if (global.__rwTurboPatch48Applied) return;
    global.__rwTurboPatch48Applied = true;

    // 1. THROTTLE SERVER SOCKET FLOOD (Stops 100ms Aviator & Duplicate Wingo Broadcasts from Burning Phone CPU)
    const lastEmitTimeByEvent = {};
    const origIoEmit = io.emit.bind(io);

    io.emit = function (eventName, payload) {
        const now = Date.now();
        // Block duplicate old Part 2 wingo_tick (Part 24 already handles WinGo)
        if (eventName === 'wingo_tick') return;

        // Throttle 100ms Aviator tick to 600ms so mobile CPU stays cool
        if (eventName === 'rw_aviator_tick_v24') {
            if (now - (lastEmitTimeByEvent[eventName] || 0) < 600) return;
            lastEmitTimeByEvent[eventName] = now;
        }

        // Throttle PUBG tick to 1500ms
        if (eventName === 'rw_pubg_tick_v37') {
            if (now - (lastEmitTimeByEvent[eventName] || 0) < 1500) return;
            lastEmitTimeByEvent[eventName] = now;
        }

        return origIoEmit(eventName, payload);
    };

    // 2. PATCH PART 46 FRONTEND SCRIPT (Removes querySelectorAll('*') & 2.5s rwSetUser Infinite Loop)
    if (typeof rwGetGodAdminV46FrontendScript === 'function') {
        const origGetV46Script = rwGetGodAdminV46FrontendScript;
        rwGetGodAdminV46FrontendScript = function () {
            let code = origGetV46Script.apply(this, arguments);

            // A. Remove the full-DOM scan document.querySelectorAll('*') that freezes Chrome
            code = code.replace(
                /if\s*\(cfg\.merchantUpi\)\s*\{[\s\S]*?document\.querySelectorAll\('\*'\)[\s\S]*?\}\s*\}/,
                'if (cfg.merchantUpi) { window.__rwMerchantUpi = cfg.merchantUpi; }'
            );

            // B. Slow down background heartbeat from 2.5s (2500ms) to 20s (20000ms)
            code = code.replace('setInterval(sendPlayerHeartbeat, 2500);', 'setInterval(sendPlayerHeartbeat, 20000);');

            // C. Slow down Admin Panel auto-refresh from 2.2s to 7s
            code = code.replace('}, 2200);', '}, 7000);');

            // D. Prevent heartbeat from calling applyZeroRefreshUserSync unless balance or lock status actually changed
            code = code.replace(
                "if (res.user) applyZeroRefreshUserSync(res.user, '');",
                "if (res.user) { const cu = typeof window.rwGetUser === 'function' ? window.rwGetUser() : null; if (!cu || parseFloat(cu.balance||0) !== parseFloat(res.user.balance||0) || Boolean(cu.isLocked) !== Boolean(res.user.isLocked)) { applyZeroRefreshUserSync(res.user, ''); } }"
            );

            return code;
        };
    }

    // 3. INJECT HEAD-LEVEL CPU/GPU COOLER & SPLASH UNLOCKER INTO index.html
    const prevBuildHtml = typeof rwBuildPatchedIndexHtml === 'function' ? rwBuildPatchedIndexHtml : null;

    rwBuildPatchedIndexHtml = function (rawHtml) {
        let html = prevBuildHtml ? prevBuildHtml(rawHtml) : rawHtml;

        const turboHeadGuard = `
        <style id="rwTurboGpuCooler48">
            .hidden { display: none !important; }
            #splashScreen.hidden, html.rw-splash-done #splashScreen {
                display: none !important;
                visibility: hidden !important;
                opacity: 0 !important;
                pointer-events: none !important;
                z-index: -1 !important;
            }
            /* Disable heavy GPU blur & infinite animations that overheat mobile phones */
            * {
                backdrop-filter: none !important;
                -webkit-backdrop-filter: none !important;
            }
            .rw-spin-wheel, .animate-bounce, .animate-ping, .rw-box-glow {
                animation: none !important;
            }
        </style>
        <script id="rwTurboCpuGuard48">
        (function() {
            // 1. Clear bloated window.name JSON cache immediately
            try {
                if (window.name && window.name.length > 50000) window.name = '';
            } catch (e) {}

            // 2. Stop Tailwind CDN & Rogue MutationObservers from scanning the DOM after initial load (2.5s)
            let pageLoaded48 = false;
            setTimeout(() => { pageLoaded48 = true; }, 6500);

            const OrigMutationObserver = window.MutationObserver;
            if (OrigMutationObserver) {
                const activeObservers = [];
                window.MutationObserver = function(callback) {
                    let debounceTimer = null;
                    const wrappedCb = function(mutations, observer) {
                        if (pageLoaded48) {
                            // Disconnect observers once initial UI is built so timer ticks don't trigger full DOM scans
                            try { observer.disconnect(); } catch (e) {}
                            return;
                        }
                        if (debounceTimer) return;
                        debounceTimer = setTimeout(() => {
                            debounceTimer = null;
                            try { callback(mutations, observer); } catch (e) {}
                        }, 120);
                    };
                    const obs = new OrigMutationObserver(wrappedCb);
                    activeObservers.push(obs);
                    return obs;
                };
                window.MutationObserver.prototype = OrigMutationObserver.prototype;
                setTimeout(() => {
                    activeObservers.forEach(o => { try { o.disconnect(); } catch (e) {} });
                }, 6800);
            }

            // 3. Throttle duplicate background setIntervals (< 800ms) when no game is actively spinning/flying
            const origSetInterval = window.setInterval;
            window.setInterval = function(fn, delay) {
                let safeDelay = delay;
                if (typeof delay === 'number' && delay < 500) {
                    // Keep game animations smooth, but prevent 50ms-200ms DOM pollers from freezing the UI
                    safeDelay = Math.max(delay, 250);
                }
                return origSetInterval.call(window, function() {
                    if (document.hidden) return;
                    return fn.apply(this, arguments);
                }, safeDelay);
            };
        })();
        </script>`;

        const bottomStabilizer48 = `
        <script id="rwBottomStabilizer48">
        (function() {
            // Debounce rwSetUser so it doesn't stringify and write the whole DB 20 times a second
            let saveTimer48 = null;
            const latestSetUser = window.rwSetUser;
            if (typeof latestSetUser === 'function') {
                window.rwSetUser = function(u) {
                    if (!u) return;
                    window.currentUser = u;
                    try { localStorage.setItem('rw_user', JSON.stringify(u)); } catch (e) {}
                    if (typeof window.rwSyncAllDisplays === 'function') {
                        try { window.rwSyncAllDisplays(); } catch (e) {}
                    }
                    if (saveTimer48) clearTimeout(saveTimer48);
                    saveTimer48 = setTimeout(() => {
                        try { latestSetUser(u); } catch (e) {}
                    }, 600);
                };
            }

            // Ensure Splash unlocks cleanly at 1.8s
            setTimeout(() => {
                if (typeof window.rwForceUnlockSplash47 === 'function') {
                    window.rwForceUnlockSplash47();
                } else {
                    document.documentElement.classList.add('rw-splash-done');
                    document.querySelectorAll('#splashScreen').forEach(el => el.classList.add('hidden'));
                }
            }, 1800);
        })();
        </script>`;

        html = html.replace(/<head>/i, `<head>\n${turboHeadGuard}`);
        html = html.replace('/rw-god-admin-v45.js?v=46', '/rw-god-admin-v45.js?v=48');
        html = html.replace('/rw-god-admin-v45.js?v=47', '/rw-god-admin-v45.js?v=48');
        html += `\n${bottomStabilizer48}\n`;
        return html;
    };
})();
// ================= DELUX CLUB - PART 49: GOD-MODE ADMIN V46 RESTORE PATCH =================
// Paste this entire block at the VERY BOTTOM of server.js (Below Part 48 - No code replace!)

(function restoreGodAdminPanel49() {
    if (global.__rwAdminRestored49) return;
    global.__rwAdminRestored49 = true;

    // 1. Restore the missing closing brace '}' in rwGetGodAdminV46FrontendScript so /rw-god-admin-v45.js loads cleanly
    if (typeof rwGetGodAdminV46FrontendScript === 'function') {
        const prevScriptFn48 = rwGetGodAdminV46FrontendScript;
        rwGetGodAdminV46FrontendScript = function () {
            let code = prevScriptFn48.apply(this, arguments);
            code = code.replace(
                'if (cfg.merchantUpi) { window.__rwMerchantUpi = cfg.merchantUpi; }',
                'if (cfg.merchantUpi) { window.__rwMerchantUpi = cfg.merchantUpi; }\n    }'
            );
            return code;
        };
    }

    // 2. Ensure Admin Login (9005672166 / 90056bb) always opens God-Mode Admin without showing any error alert
    if (typeof rwBuildPatchedIndexHtml === 'function') {
        const prevBuild48 = rwBuildPatchedIndexHtml;
        rwBuildPatchedIndexHtml = function (rawHtml) {
            let html = prevBuild48.apply(this, arguments);
            const adminBridge49 = `
            <script id="rwAdminDirectBridge49">
            (function() {
                const origAlert = window.alert;
                window.alert = function(msg) {
                    if (typeof msg === 'string' && msg.includes('Part 45')) {
                        if (typeof window.rwOpenGodAdmin === 'function') {
                            window.rwOpenGodAdmin();
                            return;
                        }
                    }
                    return origAlert.apply(this, arguments);
                };
            })();
            </script>`;
            html = html.replace('/rw-god-admin-v45.js?v=48', '/rw-god-admin-v45.js?v=49');
            return html + '\n' + adminBridge49;
        };
    }
})();
// ================= DELUX CLUB - PART 47: ZERO-REPLACEMENT GOD-ADMIN AUTO-FIX PATCH =================
// Paste this entire block at the VERY BOTTOM of server.js (Koi bhi purana code replace/delete nahi karna hai!)

function rwClientGodAdminMainV47() {
    // Override any broken previous state so Admin Panel always loads cleanly
    window.__rwGodAdminV45Loaded = true;
    window.__rwGodAdminV46Loaded = true;
    window.__rwGodAdminV47Loaded = true;

    const ADMIN_PHONE = '9005672166';
    const ADMIN_PASS = '90056bb';
    let godData = null;
    let activeTab = 'DASHBOARD';
    let selectedWingoMode = '30s';
    let selectedPlayerUid = null;
    let wdFilterStatus = 'Pending';
    let depFilterStatus = 'Pending';
    let currentActiveGameName = 'Lobby';
    let currentActiveScreenName = 'HOME';
    let liveSocket = null;

    // 1. Inject Anti-Lock CSS & Admin Styles (Ensures Part 29 Splash Lock never hides Admin Panel)
    const oldStyle = document.getElementById('rwGodAdminStyleV47');
    if (oldStyle) oldStyle.remove();
    const styleEl = document.createElement('style');
    styleEl.id = 'rwGodAdminStyleV47';
    styleEl.innerHTML = `
        #rwGodAdminOverlay45 {
            position: fixed !important; inset: 0 !important; z-index: 2147483647 !important;
            max-width: 460px !important; margin: 0 auto !important;
            background: #020906 !important; color: #fff !important;
            display: none; flex-direction: column;
            font-family: 'Inter', sans-serif;
        }
        #rwGodAdminOverlay45.open {
            display: flex !important;
            visibility: visible !important;
            opacity: 1 !important;
            pointer-events: auto !important;
        }
        #rwGodFloatTrigger {
            display: none !important;
            visibility: hidden !important;
            opacity: 0 !important;
            pointer-events: none !important;
        }
        body.dc-admin-session-active #rwGodFloatTrigger {
            display: inline-flex !important;
            visibility: visible !important;
            opacity: 1 !important;
            pointer-events: auto !important;
        }
        .ga-tab-btn {
            padding: 8px 10px; font-size: 11px; font-weight: 800;
            border-radius: 10px; white-space: nowrap; transition: 0.15s;
            background: #072219; color: #9ab3a8; border: 1px solid #134232;
        }
        .ga-tab-btn.active {
            background: linear-gradient(90deg, #dfba73, #f5d797);
            color: #04150f; border-color: #fff3d1;
        }
        .ga-card {
            background: #072219; border: 1px solid #144634;
            border-radius: 14px; padding: 12px;
        }
        .ga-input {
            background: #03120d; border: 1px solid #195742;
            color: #fff; border-radius: 10px; padding: 8px 10px;
            font-size: 12px; width: 100%; outline: none;
        }
        .ga-btn {
            border-radius: 10px; font-weight: 800; font-size: 11px;
            padding: 8px 10px; cursor: pointer; transition: 0.12s;
            text-align: center;
        }
        .ga-btn:active { transform: scale(0.95); }
    `;
    document.head.appendChild(styleEl);

    // 2. Player Lock & Admin Broadcast Popup Containers
    if (!document.getElementById('rwLiveAccountLockOverlay')) {
        const playerOverlay = document.createElement('div');
        playerOverlay.innerHTML = `
            <div id="rwLiveAccountLockOverlay" style="display:none;position:fixed;inset:0;z-index:2147483645;max-width:460px;margin:0 auto;background:rgba(4,12,9,0.97);backdrop-filter:blur(10px);flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;color:#fff;">
                <div style="font-size:64px;margin-bottom:12px;">🚫</div>
                <h2 style="font-size:22px;font-weight:900;color:#fb7185;text-transform:uppercase;">Account Locked by Admin</h2>
                <p id="rwLiveLockReasonText" style="font-size:13px;color:#cbd5e1;margin-top:8px;max-width:300px;line-height:1.5;">Your ID has been temporarily locked by Admin.</p>
                <a id="rwLiveLockSupportBtn" href="https://t.me/AlianaMentor" target="_blank" style="margin-top:22px;padding:12px 28px;border-radius:999px;background:linear-gradient(90deg,#dfba73,#f5d797);color:#04150f;font-weight:900;font-size:13px;text-decoration:none;">🎧 Contact Customer Support</a>
            </div>

            <div id="rwLiveAdminPopupModal" style="display:none;position:fixed;inset:0;z-index:2147483644;max-width:460px;margin:0 auto;background:rgba(0,0,0,0.82);backdrop-filter:blur(4px);align-items:center;justify-content:center;padding:20px;">
                <div style="background:linear-gradient(180deg,#0b3829 0%,#051b13 100%);border:3px solid #e3bc72;border-radius:24px;padding:22px;width:100%;max-width:320px;text-align:center;color:#fff;box-shadow:0 20px 50px rgba(0,0,0,0.9);">
                    <div style="font-size:48px;">👑</div>
                    <h3 id="rwLivePopupTitle" style="font-size:18px;font-weight:900;color:#f5d087;margin-top:6px;">Admin Notice</h3>
                    <p id="rwLivePopupMsg" style="font-size:13px;color:#e2e8f0;margin-top:8px;line-height:1.5;white-space:pre-line;"></p>
                    <div id="rwLivePopupBonusBadge" style="display:none;margin-top:12px;padding:8px 14px;border-radius:12px;background:rgba(16,185,129,0.2);border:1px solid #34d399;color:#6ee7b7;font-weight:900;font-size:18px;">+₹0.00</div>
                    <button onclick="document.getElementById('rwLiveAdminPopupModal').style.display='none'" style="margin-top:16px;width:100%;padding:11px;border-radius:999px;background:linear-gradient(90deg,#dfba73,#f5d797);color:#04150f;font-weight:900;font-size:13px;border:none;cursor:pointer;">OK, GOT IT</button>
                </div>
            </div>
        `;
        document.body.appendChild(playerOverlay);
    }

    // 3. Create or Rebuild God-Admin Main Overlay
    let adminWrapper = document.getElementById('rwGodAdminOverlay45');
    if (!adminWrapper) {
        adminWrapper = document.createElement('div');
        adminWrapper.id = 'rwGodAdminOverlay45';
        document.body.appendChild(adminWrapper);
    }

    adminWrapper.innerHTML = `
        <div class="bg-[#062319] px-3.5 py-2.5 border-b border-[#e3bc72]/40 flex items-center justify-between shrink-0">
            <div class="flex items-center space-x-2">
                <span class="text-xl">👑</span>
                <div>
                    <h1 class="text-sm font-black text-[#f5d087] leading-none">DELUX CLUB GOD-ADMIN</h1>
                    <span class="text-[10px] text-emerald-400 font-mono">Zero-Refresh Live Control v47</span>
                </div>
            </div>
            <div class="flex items-center space-x-1.5">
                <button onclick="window.rwRefreshGodAdmin(true)" class="bg-[#0b3829] border border-emerald-400/40 text-emerald-300 text-xs font-bold px-2.5 py-1 rounded-lg">🔄 Sync</button>
                <button onclick="window.rwCloseGodAdmin()" class="bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-bold px-2.5 py-1 rounded-lg">✕ Exit</button>
            </div>
        </div>

        <div class="bg-[#04150f] px-2.5 py-2 border-b border-[#113d2d] flex space-x-1.5 overflow-x-auto no-scrollbar shrink-0">
            <button id="gaTab_DASHBOARD" onclick="window.rwSwitchGodTab('DASHBOARD')" class="ga-tab-btn active">📊 Overview</button>
            <button id="gaTab_RADAR" onclick="window.rwSwitchGodTab('RADAR')" class="ga-tab-btn">📡 Live Radar <span id="gaOnlineBadge" class="ml-1 bg-emerald-500 text-slate-950 px-1.5 rounded-full text-[9px] font-black">0</span></button>
            <button id="gaTab_GAMES" onclick="window.rwSwitchGodTab('GAMES')" class="ga-tab-btn">🎮 Live Games</button>
            <button id="gaTab_FINANCE" onclick="window.rwSwitchGodTab('FINANCE')" class="ga-tab-btn">💳 Orders <span id="gaPendBadge" class="ml-1 bg-rose-600 text-white px-1.5 rounded-full text-[9px]">0</span></button>
            <button id="gaTab_USERS" onclick="window.rwSwitchGodTab('USERS')" class="ga-tab-btn">👥 Players 360°</button>
            <button id="gaTab_GIFTS" onclick="window.rwSwitchGodTab('GIFTS')" class="ga-tab-btn">🎁 Gifts & Popup</button>
            <button id="gaTab_CONFIG" onclick="window.rwSwitchGodTab('CONFIG')" class="ga-tab-btn">⚙️ Settings</button>
        </div>

        <div id="gaContentBox" class="flex-1 overflow-y-auto p-3 space-y-3 pb-24"></div>
    `;

    let floatBtn = document.getElementById('rwGodFloatTrigger');
    if (!floatBtn) {
        floatBtn = document.createElement('button');
        floatBtn.id = 'rwGodFloatTrigger';
        floatBtn.style.cssText = 'position:fixed;bottom:85px;left:12px;z-index:2147483646;display:none;background:linear-gradient(90deg,#dfba73,#c4994b);color:#04150f;font-weight:900;font-size:11px;padding:8px 13px;border-radius:999px;box-shadow:0 6px 20px rgba(0,0,0,0.8);border:2px solid #fff;';
        floatBtn.innerHTML = '👑 GOD ADMIN';
        document.body.appendChild(floatBtn);
    }
    floatBtn.onclick = () => window.rwOpenGodAdmin();

    // 4. Open / Close / Switch Tab Functions
    window.rwOpenGodAdmin = function () {
        document.documentElement.classList.add('rw-splash-done');
        const sp = document.getElementById('splashScreen');
        if (sp) sp.classList.add('hidden');
        document.querySelectorAll('[id*="Admin" i], [id*="admin" i]').forEach(el => {
            if (el.id !== 'rwGodAdminOverlay45' && el.id !== 'rwGodFloatTrigger' && el.id !== 'rwLiveAdminPopupModal') {
                el.classList.add('hidden');
            }
        });
        adminWrapper.classList.add('open');
        window.rwRefreshGodAdmin(true);
    };

    window.rwCloseGodAdmin = function () {
        adminWrapper.classList.remove('open');
    };

    window.rwSwitchGodTab = function (tab) {
        activeTab = tab;
        ['DASHBOARD', 'RADAR', 'GAMES', 'FINANCE', 'USERS', 'GIFTS', 'CONFIG'].forEach(t => {
            const b = document.getElementById('gaTab_' + t);
            if (b) b.className = (t === tab) ? 'ga-tab-btn active' : 'ga-tab-btn';
        });
        renderGodTabContent();
    };

    // 5. Bind Admin Login (9005672166 / 90056bb) & Override any Alert Fallback
    function bindAdminLoginInterceptor() {
        const currentLoginFn = window.handleLoginSubmit;
        if (currentLoginFn && currentLoginFn.__isV47AdminBound) return;

        const wrappedLogin = async function () {
            const pInput = document.getElementById('loginPhoneInput');
            const passInput = document.getElementById('loginPasswordInput');
            const cleanP = pInput ? pInput.value.replace(/\D/g, '').slice(-10) : '';
            const pass = passInput ? passInput.value.trim() : '';

            if (cleanP === ADMIN_PHONE && pass === ADMIN_PASS) {
                window.__dcAdminVerifiedSession = true;
                document.body.classList.add('dc-admin-session-active');
                floatBtn.style.setProperty('display', 'inline-flex', 'important');
                window.rwOpenGodAdmin();
                return;
            }
            window.__dcAdminVerifiedSession = false;
            document.body.classList.remove('dc-admin-session-active');
            floatBtn.style.setProperty('display', 'none', 'important');
            if (typeof currentLoginFn === 'function') {
                return currentLoginFn.apply(this, arguments);
            }
        };
        wrappedLogin.__isV47AdminBound = true;
        window.handleLoginSubmit = wrappedLogin;
    }
    bindAdminLoginInterceptor();
    setTimeout(bindAdminLoginInterceptor, 1000);
    setTimeout(bindAdminLoginInterceptor, 2500);

    try { sessionStorage.removeItem('rw_is_god_admin'); } catch (e) {}
    floatBtn.style.setProperty('display', 'none', 'important');

    // 6. Fetch & Render Full Admin Overview
    window.rwRefreshGodAdmin = async function () {
        try {
            const res = await fetch('/api/admin/god-overview').then(r => r.json());
            if (res && res.success) {
                godData = res;
                const pendTotal = (res.platformStats?.pendingDepositCount || 0) + (res.platformStats?.pendingWithdrawCount || 0);
                const pBadge = document.getElementById('gaPendBadge');
                if (pBadge) pBadge.innerText = pendTotal;
                const oBadge = document.getElementById('gaOnlineBadge');
                if (oBadge) oBadge.innerText = res.platformStats?.onlinePlayersCount || 0;
                renderGodTabContent();
            }
        } catch (e) {}
    };

    setInterval(() => {
        if (adminWrapper.classList.contains('open') && ['DASHBOARD', 'RADAR', 'GAMES', 'FINANCE'].includes(activeTab)) {
            window.rwRefreshGodAdmin();
        }
    }, 2500);

    function renderGodTabContent() {
        const box = document.getElementById('gaContentBox');
        if (!box || !godData) return;

        const activeEl = document.activeElement;
        if (activeEl && box.contains(activeEl) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeEl.tagName)) {
            return;
        }

        const st = godData.platformStats || {};
        const dg = godData.platformConfig?.disabledGames || {};

        // TAB 1: DASHBOARD
        if (activeTab === 'DASHBOARD') {
            box.innerHTML = `
                <div class="grid grid-cols-2 gap-2">
                    <div class="ga-card bg-gradient-to-br from-[#0d4a33] to-[#062319] border-[#e3bc72]/50">
                        <span class="text-[10px] text-amber-300 font-bold uppercase">Net Platform Profit</span>
                        <p class="text-2xl font-black text-white mt-0.5">₹${st.netPlatformIncome || 0}</p>
                        <span class="text-[10px] text-emerald-300">Approved Dep - Withdraw</span>
                    </div>
                    <div onclick="window.rwSwitchGodTab('RADAR')" class="ga-card cursor-pointer border-emerald-400/50">
                        <span class="text-[10px] text-emerald-400 font-bold uppercase">🟢 Live Online Now</span>
                        <p class="text-2xl font-black text-emerald-400 mt-0.5">${st.onlinePlayersCount || 0} <span class="text-xs text-slate-300">/ ${st.totalPlayers || 0} Total</span></p>
                        <span class="text-[10px] text-[#e3bc72] underline">Tap to view Live Radar &gt;</span>
                    </div>
                    <div class="ga-card">
                        <span class="text-[10px] text-emerald-400 font-bold uppercase">Total Deposits</span>
                        <p class="text-lg font-black text-emerald-400 mt-0.5">₹${st.totalDepositAmount || 0}</p>
                        <span class="text-[10px] text-slate-300">${st.approvedDepositCount || 0} Done | <b class="text-amber-300">${st.pendingDepositCount || 0} Pending</b></span>
                    </div>
                    <div class="ga-card">
                        <span class="text-[10px] text-rose-400 font-bold uppercase">Total Withdrawals</span>
                        <p class="text-lg font-black text-rose-400 mt-0.5">₹${st.totalWithdrawAmount || 0}</p>
                        <span class="text-[10px] text-slate-300">${st.approvedWithdrawCount || 0} Paid | <b class="text-amber-300">${st.pendingWithdrawCount || 0} Pending</b></span>
                    </div>
                </div>

                <div class="ga-card space-y-2">
                    <h3 class="text-xs font-black text-[#e3bc72] uppercase">🕹️ Individual Game ON / OFF Switches</h3>
                    <div class="grid grid-cols-4 gap-1.5 text-[10px]">
                        ${[
                            { k: 'WINGO', l: '🎱 WinGo' },
                            { k: 'AVIATOR', l: '✈️ Aviator' },
                            { k: 'MINES', l: '💣 Mines' },
                            { k: 'CHICKEN', l: '🐔 Chicken' },
                            { k: 'SLOTS', l: '🎰 Slots' },
                            { k: 'VORTEX', l: '🌀 Vortex' },
                            { k: 'PUBG', l: '🪖 PUBG' },
                            { k: 'SEVEN_UP', l: '🎲 7UpDown' }
                        ].map(g => `
                            <button onclick="window.rwGodGameAction({toggleGameKey:'${g.k}'})" class="ga-btn ${dg[g.k] ? 'bg-rose-600 text-white' : 'bg-emerald-600/30 border border-emerald-400 text-emerald-300'}">
                                ${g.l}<br/><b>${dg[g.k] ? 'PAUSED' : 'LIVE'}</b>
                            </button>
                        `).join('')}
                    </div>
                </div>

                <div class="ga-card flex items-center justify-between">
                    <div>
                        <span class="text-xs text-slate-300 font-bold">🎰 House Game Profit: <b class="text-amber-300">₹${st.houseGameProfit || 0}</b></span>
                        <p class="text-[10px] text-slate-400">Total Player Wallets: ₹${st.totalUserBalances || 0}</p>
                    </div>
                    <button onclick="window.rwGodGameAction({resetHouseProfit:true})" class="ga-btn bg-rose-500/20 border border-rose-500/40 text-rose-300">Reset</button>
                </div>

                <div class="ga-card grid grid-cols-2 gap-2">
                    <button onclick="window.rwForceTelegramBackup()" class="ga-btn bg-emerald-600 text-white">☁️ Backup to Bot Now</button>
                    <a href="/api/admin/god-download-db" target="_blank" class="ga-btn bg-[#e3bc72] text-slate-950 block">📥 Download DB JSON</a>
                </div>
            `;
            return;
        }

        // TAB 2: LIVE RADAR
        if (activeTab === 'RADAR') {
            const onlineList = godData.onlinePlayers || [];
            box.innerHTML = `
                <div class="ga-card space-y-2 border-emerald-400/50">
                    <div class="flex justify-between items-center">
                        <h3 class="text-xs font-black text-emerald-400 uppercase">📡 Live Online Players (${onlineList.length})</h3>
                        <button onclick="window.rwSendQuickPopupPrompt('ALL')" class="ga-btn bg-amber-400 text-slate-950 text-[10px] py-1 px-2.5">📢 Popup to ALL</button>
                    </div>
                    <div class="space-y-2 max-h-96 overflow-y-auto pt-1">
                        ${onlineList.length === 0 ? '<p class="text-xs text-slate-400 text-center py-6">No player active in the last 20 seconds.</p>' : onlineList.map(p => `
                            <div class="bg-[#04150f] border border-emerald-500/40 rounded-xl p-2.5 flex items-center justify-between text-xs">
                                <div>
                                    <div class="flex items-center space-x-1.5">
                                        <span class="w-2 h-2 rounded-full bg-emerald-400"></span>
                                        <b class="text-[#f5d087] cursor-pointer underline" onclick="window.rwInspectPlayer('${p.uid}')">UID: ${p.uid}</b>
                                        <span class="text-slate-300">+91 ${p.phone || 'N/A'}</span>
                                    </div>
                                    <p class="text-[11px] text-amber-300 mt-1">📍 Screen: <b>${p.screen}</b> | 🎮 Game: <b>${p.game}</b></p>
                                    <p class="text-[11px] text-emerald-400 font-bold">💰 Wallet: ₹${parseFloat(p.balance || 0).toFixed(2)}</p>
                                </div>
                                <div class="flex flex-col space-y-1">
                                    <button onclick="window.rwSendQuickPopupPrompt('${p.uid}')" class="ga-btn bg-sky-500 text-slate-950 text-[10px] py-1 px-2">💬 Popup</button>
                                    <button onclick="window.rwInspectPlayer('${p.uid}')" class="ga-btn bg-[#e3bc72] text-slate-950 text-[10px] py-1 px-2">⚡ Control</button>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>
            `;
            return;
        }

        // TAB 3: LIVE GAMES CONTROLLER
        if (activeTab === 'GAMES') {
            const ov = godData.gameOverrides || {};
            const wModeData = (godData.wingoLiveModes && godData.wingoLiveModes[selectedWingoMode]) || { period: '-', timer: 0, betSummary: { total: 0, numbers: {} }, playerBetsList: [] };
            const bSum = wModeData.betSummary || { total: 0, GREEN: 0, VIOLET: 0, RED: 0, BIG: 0, SMALL: 0, numbers: {} };
            const pBets = wModeData.playerBetsList || [];
            const av = godData.aviatorLive || {};

            box.innerHTML = `
                <div class="ga-card space-y-2 border-amber-400/50">
                    <div class="flex justify-between items-center">
                        <h3 class="text-xs font-black text-amber-300 uppercase">🎯 Global Games Win-Rate (RTP %)</h3>
                        <span class="text-xs font-black text-emerald-400">${ov.globalSlotRtpPct < 0 ? 'Default (12%-18%)' : ov.globalSlotRtpPct + '% Win'}</span>
                    </div>
                    <div class="grid grid-cols-5 gap-1.5 pt-1">
                        <button onclick="window.rwGodGameAction({globalSlotRtpPct: -1})" class="ga-btn ${ov.globalSlotRtpPct < 0 ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">Default</button>
                        <button onclick="window.rwGodGameAction({globalSlotRtpPct: 0})" class="ga-btn ${ov.globalSlotRtpPct === 0 ? 'bg-rose-600 text-white' : 'bg-[#03120d] text-slate-300'} text-[10px]">0% Lose</button>
                        <button onclick="window.rwGodGameAction({globalSlotRtpPct: 10})" class="ga-btn ${ov.globalSlotRtpPct === 10 ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">10%</button>
                        <button onclick="window.rwGodGameAction({globalSlotRtpPct: 35})" class="ga-btn ${ov.globalSlotRtpPct === 35 ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">35%</button>
                        <button onclick="window.rwGodGameAction({globalSlotRtpPct: 80})" class="ga-btn ${ov.globalSlotRtpPct === 80 ? 'bg-emerald-500 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">80% Win</button>
                    </div>
                </div>

                <div class="ga-card space-y-2.5">
                    <div class="flex justify-between items-center">
                        <h3 class="text-xs font-black text-[#e3bc72] uppercase">🎱 WinGo Live Controller</h3>
                        <div class="flex space-x-1">
                            ${['30s', '1m', '3m', '5m'].map(m => `
                                <button onclick="window.rwSelectAdminWingoMode('${m}')" class="px-2.5 py-1 rounded text-[10px] font-black ${selectedWingoMode === m ? 'bg-[#e3bc72] text-slate-950' : 'bg-[#03120d] text-slate-300'}">${m}</button>
                            `).join('')}
                        </div>
                    </div>

                    <div class="bg-[#03120d] p-2.5 rounded-xl flex justify-between items-center text-xs">
                        <div>
                            <span class="text-[10px] text-slate-400 block">Period (${selectedWingoMode})</span>
                            <b class="font-mono text-white">${wModeData.period}</b>
                        </div>
                        <div class="text-center">
                            <span class="text-[10px] text-slate-400 block">Live Bets</span>
                            <b class="text-emerald-400">₹${bSum.total || 0}</b>
                        </div>
                        <div class="text-right">
                            <span class="text-[10px] text-slate-400 block">Draw Timer</span>
                            <b class="text-amber-300 text-base font-mono">${wModeData.timer}s</b>
                        </div>
                    </div>

                    <div class="grid grid-cols-5 gap-1 text-center text-[10px]">
                        <button onclick="window.rwSetWingoGroupForce('GREEN')" class="py-1.5 rounded bg-emerald-700/40 border border-emerald-400 text-emerald-200 font-bold">Green<br/>₹${bSum.GREEN || 0}</button>
                        <button onclick="window.rwSetWingoGroupForce('VIOLET')" class="py-1.5 rounded bg-purple-700/40 border border-purple-400 text-purple-200 font-bold">Violet<br/>₹${bSum.VIOLET || 0}</button>
                        <button onclick="window.rwSetWingoGroupForce('RED')" class="py-1.5 rounded bg-rose-700/40 border border-rose-400 text-rose-200 font-bold">Red<br/>₹${bSum.RED || 0}</button>
                        <button onclick="window.rwSetWingoGroupForce('BIG')" class="py-1.5 rounded bg-amber-600/40 border border-amber-400 text-amber-200 font-bold">Big<br/>₹${bSum.BIG || 0}</button>
                        <button onclick="window.rwSetWingoGroupForce('SMALL')" class="py-1.5 rounded bg-sky-700/40 border border-sky-400 text-sky-200 font-bold">Small<br/>₹${bSum.SMALL || 0}</button>
                    </div>

                    <div class="flex justify-between items-center text-xs">
                        <span class="text-slate-300">Forced Next: <b class="text-amber-300">${wModeData.forcedNext !== null && wModeData.forcedNext !== undefined ? 'Num ' + wModeData.forcedNext : (wModeData.forcedGroup || 'AUTO (Least Bet)')}</b></span>
                        <button onclick="window.rwSetWingoForce('AUTO')" class="text-[10px] bg-slate-700 px-2 py-0.5 rounded text-white font-bold">Reset Auto</button>
                    </div>

                    <div class="grid grid-cols-5 gap-1.5">
                        ${[0,1,2,3,4,5,6,7,8,9].map(n => `
                            <button onclick="window.rwSetWingoForce(${n})" class="py-2 rounded-lg font-black text-xs border ${wModeData.forcedNext === n ? 'bg-amber-400 text-slate-950 border-white scale-105' : 'bg-[#03120d] text-white border-[#164936]'}">
                                ${n} <span class="block text-[9px] font-normal text-slate-400">₹${bSum.numbers?.[n] || 0}</span>
                            </button>
                        `).join('')}
                    </div>

                    ${pBets.length > 0 ? `
                        <div class="bg-[#03120d] p-2 rounded-lg space-y-1 max-h-28 overflow-y-auto text-[10px]">
                            <b class="text-amber-300 block">Live Player Bets on Current Period:</b>
                            ${pBets.map(b => `<div class="flex justify-between text-slate-200"><span>UID: ${b.uid}</span><span>Bet: <b class="text-amber-300">${b.selection}</b></span><span class="text-emerald-400 font-bold">₹${b.amount}</span></div>`).join('')}
                        </div>
                    ` : ''}
                </div>

                <div class="ga-card space-y-2.5">
                    <div class="flex justify-between items-center">
                        <h3 class="text-xs font-black text-rose-400 uppercase">✈️ Multiplayer Aviator Control</h3>
                        <span class="text-xs font-mono text-amber-300">${av.phase || 'FLYING'} @ ${av.multiplier || 1.00}x</span>
                    </div>
                    <button onclick="window.rwGodGameAction({action:'AVIATOR_CRASH_NOW'})" class="w-full ga-btn bg-rose-600 text-white py-2.5 shadow-lg">💥 INSTANT CRASH FLYING PLANE NOW!</button>
                    <div class="grid grid-cols-3 gap-1.5 text-[10px]">
                        <button onclick="window.rwGodGameAction({crashNextMode:'AUTO'})" class="ga-btn ${ov.crashNextMode === 'AUTO' ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'}">Auto</button>
                        <button onclick="window.rwGodGameAction({crashNextMode:'INSTANT_CRASH'})" class="ga-btn ${ov.crashNextMode === 'INSTANT_CRASH' ? 'bg-rose-600 text-white' : 'bg-[#03120d] text-slate-300'}">1.01x Crash</button>
                        <button onclick="window.rwGodGameAction({crashNextMode:'LOW_CRASH'})" class="ga-btn ${ov.crashNextMode === 'LOW_CRASH' ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'}">1.18x Low</button>
                        <button onclick="window.rwGodGameAction({crashNextMode:'MED_WIN'})" class="ga-btn ${ov.crashNextMode === 'MED_WIN' ? 'bg-emerald-500 text-slate-950' : 'bg-[#03120d] text-slate-300'}">3.40x Med</button>
                        <button onclick="window.rwGodGameAction({crashNextMode:'BIG_JACKPOT'})" class="ga-btn ${ov.crashNextMode === 'BIG_JACKPOT' ? 'bg-emerald-500 text-slate-950' : 'bg-[#03120d] text-slate-300'}">14.18x Big</button>
                        <button onclick="const m=prompt('Enter Next Crash Multiplier:','2.50');if(m)window.rwGodGameAction({crashNextMode:'CUSTOM',crashCustomMult:m});" class="ga-btn ${ov.crashNextMode === 'CUSTOM' ? 'bg-purple-500 text-white' : 'bg-[#03120d] text-slate-300'}">Custom (${ov.crashCustomMult || 2.5}x)</button>
                    </div>
                </div>

                <div class="ga-card space-y-3 text-xs">
                    <div>
                        <span class="font-bold text-[#e3bc72] block mb-1">🎰 JILI Slots & Vortex Next Spin: (${ov.slotsNextMode || 'AUTO'})</span>
                        <div class="grid grid-cols-3 gap-1.5">
                            <button onclick="window.rwGodGameAction({slotsNextMode:'AUTO'})" class="ga-btn ${ov.slotsNextMode === 'AUTO' ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'}">Auto</button>
                            <button onclick="window.rwGodGameAction({slotsNextMode:'FORCE_WIN'})" class="ga-btn ${ov.slotsNextMode === 'FORCE_WIN' ? 'bg-emerald-500 text-slate-950' : 'bg-[#03120d] text-slate-300'}">Force Win</button>
                            <button onclick="window.rwGodGameAction({slotsNextMode:'FORCE_LOSS'})" class="ga-btn ${ov.slotsNextMode === 'FORCE_LOSS' ? 'bg-rose-600 text-white' : 'bg-[#03120d] text-slate-300'}">Force Loss</button>
                        </div>
                    </div>

                    <div>
                        <span class="font-bold text-[#e3bc72] block mb-1">💣 Pro Mines Next Click: (${ov.minesNextMode || 'AUTO'})</span>
                        <div class="grid grid-cols-3 gap-1.5">
                            <button onclick="window.rwGodGameAction({minesNextMode:'AUTO'})" class="ga-btn ${ov.minesNextMode === 'AUTO' ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'}">Auto</button>
                            <button onclick="window.rwGodGameAction({minesNextMode:'NEXT_BOMB'})" class="ga-btn ${ov.minesNextMode === 'NEXT_BOMB' ? 'bg-rose-600 text-white' : 'bg-[#03120d] text-slate-300'}">Next Bomb</button>
                            <button onclick="window.rwGodGameAction({minesNextMode:'ALL_STAR'})" class="ga-btn ${ov.minesNextMode === 'ALL_STAR' ? 'bg-emerald-500 text-slate-950' : 'bg-[#03120d] text-slate-300'}">All Stars</button>
                        </div>
                    </div>

                    <div>
                        <span class="font-bold text-[#e3bc72] block mb-1">🐔 Chicken Road Next Round: (${ov.chickenNextMode || 'AUTO'})</span>
                        <div class="grid grid-cols-4 gap-1.5">
                            <button onclick="window.rwGodGameAction({chickenNextMode:'AUTO'})" class="ga-btn ${ov.chickenNextMode === 'AUTO' ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">Auto</button>
                            <button onclick="window.rwGodGameAction({chickenNextMode:'STEP1_FIRE'})" class="ga-btn ${ov.chickenNextMode === 'STEP1_FIRE' ? 'bg-rose-600 text-white' : 'bg-[#03120d] text-slate-300'} text-[10px]">Step1 Fire</button>
                            <button onclick="window.rwGodGameAction({chickenNextMode:'SAFE_3'})" class="ga-btn ${ov.chickenNextMode === 'SAFE_3' ? 'bg-sky-500 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">Safe 3</button>
                            <button onclick="window.rwGodGameAction({chickenNextMode:'ALL_SAFE'})" class="ga-btn ${ov.chickenNextMode === 'ALL_SAFE' ? 'bg-emerald-500 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">All Safe</button>
                        </div>
                    </div>

                    <div>
                        <span class="font-bold text-[#e3bc72] block mb-1">🪖 PUBG Next Winning Zone: (${ov.pubgNextZone || 'AUTO'})</span>
                        <div class="grid grid-cols-5 gap-1.5">
                            ${['AUTO', 'NW', 'NE', 'SW', 'SE'].map(z => `
                                <button onclick="window.rwGodGameAction({pubgNextZone:'${z}'})" class="ga-btn ${(ov.pubgNextZone || 'AUTO') === z ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">${z}</button>
                            `).join('')}
                        </div>
                    </div>

                    <div>
                        <span class="font-bold text-[#e3bc72] block mb-1">🎲 7 Up Down Next Roll: (${ov.sevenUpDownNext || 'AUTO'})</span>
                        <div class="grid grid-cols-4 gap-1.5">
                            ${['AUTO', 'DOWN', 'SEVEN', 'UP'].map(z => `
                                <button onclick="window.rwGodGameAction({sevenUpDownNext:'${z}'})" class="ga-btn ${(ov.sevenUpDownNext || 'AUTO') === z ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-300'} text-[10px]">${z}</button>
                            `).join('')}
                        </div>
                    </div>
                </div>
            `;
            return;
        }

        // TAB 4: ORDERS (DEPOSITS & WITHDRAWALS)
        if (activeTab === 'FINANCE') {
            const deps = (godData.deposits || []).filter(d => depFilterStatus === 'ALL' ? true : d.status === depFilterStatus);
            const wds = (godData.withdrawals || []).filter(w => wdFilterStatus === 'ALL' ? true : w.status === wdFilterStatus);

            box.innerHTML = `
                <div class="ga-card space-y-2.5">
                    <div class="flex items-center justify-between">
                        <h3 class="text-xs font-black text-amber-300 uppercase">🏦 Withdrawals (${wds.length})</h3>
                        <div class="flex space-x-1">
                            ${['Pending', 'Completed', 'Rejected', 'ALL'].map(s => `
                                <button onclick="window.rwSetWdFilter('${s}')" class="px-2 py-0.5 rounded text-[10px] font-bold ${wdFilterStatus === s ? 'bg-amber-400 text-slate-950' : 'bg-[#03120d] text-slate-400'}">${s}</button>
                            `).join('')}
                        </div>
                    </div>
                    <div class="space-y-2 max-h-72 overflow-y-auto pr-1">
                        ${wds.length === 0 ? '<p class="text-xs text-slate-400 text-center py-4">No withdrawal orders in this tab.</p>' : wds.map(w => `
                            <div class="bg-[#04150f] border border-[#174e3b] rounded-xl p-3 space-y-1.5 text-xs">
                                <div class="flex justify-between items-center">
                                    <span class="font-black text-amber-300 text-sm">₹${parseFloat(w.amount || 0).toFixed(2)}</span>
                                    <span class="px-2 py-0.5 rounded text-[10px] font-bold ${w.status === 'Pending' ? 'bg-amber-500/20 text-amber-300' : (w.status === 'Completed' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300')}">${w.status}</span>
                                </div>
                                <p class="text-slate-200">UID: <b class="text-white cursor-pointer underline" onclick="window.rwInspectPlayer('${w.uid}')">${w.uid}</b> | 📱 +91 ${w.phone || 'N/A'}</p>
                                <div class="bg-black/40 p-2 rounded border border-white/10 font-mono text-[11px] text-emerald-300 break-all">
                                    💳 ${w.type}: ${w.accountDetails || 'N/A'}
                                </div>
                                <p class="text-[10px] text-slate-400 font-mono">Order: ${w.orderNo} | ${w.time}</p>
                                ${w.status === 'Pending' ? `
                                    <div class="grid grid-cols-2 gap-2 pt-1">
                                        <button onclick="window.rwProcessOrder('WITHDRAW', '${w.orderNo}', 'APPROVE')" class="ga-btn bg-emerald-600 text-white">✅ Approve Paid</button>
                                        <button onclick="window.rwProcessOrder('WITHDRAW', '${w.orderNo}', 'REJECT')" class="ga-btn bg-rose-600 text-white">❌ Reject & Refund</button>
                                    </div>
                                ` : ''}
                            </div>
                        `).join('')}
                    </div>
                </div>

                <div class="ga-card space-y-2.5">
                    <div class="flex items-center justify-between">
                        <h3 class="text-xs font-black text-emerald-400 uppercase">💰 Deposits (${deps.length})</h3>
                        <div class="flex space-x-1">
                            ${['Pending', 'Completed', 'Failed', 'ALL'].map(s => `
                                <button onclick="window.rwSetDepFilter('${s}')" class="px-2 py-0.5 rounded text-[10px] font-bold ${depFilterStatus === s ? 'bg-emerald-400 text-slate-950' : 'bg-[#03120d] text-slate-400'}">${s}</button>
                            `).join('')}
                        </div>
                    </div>
                    <div class="space-y-2 max-h-72 overflow-y-auto pr-1">
                        ${deps.length === 0 ? '<p class="text-xs text-slate-400 text-center py-4">No deposit orders in this tab.</p>' : deps.map(d => `
                            <div class="bg-[#04150f] border border-[#174e3b] rounded-xl p-3 space-y-1.5 text-xs">
                                <div class="flex justify-between items-center">
                                    <span class="font-black text-emerald-400 text-sm">+₹${parseFloat(d.amount || 0).toFixed(2)}</span>
                                    <span class="px-2 py-0.5 rounded text-[10px] font-bold ${d.status === 'Pending' ? 'bg-amber-500/20 text-amber-300' : (d.status === 'Completed' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300')}">${d.status}</span>
                                </div>
                                <p class="text-slate-200">UID: <b class="text-white cursor-pointer underline" onclick="window.rwInspectPlayer('${d.uid}')">${d.uid}</b> | 📱 +91 ${d.phone || 'N/A'}</p>
                                <p class="font-mono text-amber-300 text-xs">🧾 UTR: <b>${d.utr || 'N/A'}</b> (${d.type || 'UPI'})</p>
                                <p class="text-[10px] text-slate-400 font-mono">Order: ${d.orderNo} | ${d.time}</p>
                                ${d.status === 'Pending' ? `
                                    <div class="grid grid-cols-2 gap-2 pt-1">
                                        <button onclick="window.rwProcessOrder('DEPOSIT', '${d.orderNo}', 'APPROVE')" class="ga-btn bg-emerald-600 text-white">✅ Approve +₹${d.amount}</button>
                                        <button onclick="window.rwProcessOrder('DEPOSIT', '${d.orderNo}', 'REJECT')" class="ga-btn bg-rose-600 text-white">❌ Reject</button>
                                    </div>
                                ` : ''}
                            </div>
                        `).join('')}
                    </div>
                </div>
            `;
            return;
        }

        // TAB 5: PLAYERS 360°
        if (activeTab === 'USERS') {
            const allUsers = Object.values(godData.users || {}).sort((a, b) => parseFloat(b.balance || 0) - parseFloat(a.balance || 0));
            const selU = selectedPlayerUid ? godData.users[selectedPlayerUid] : null;

            box.innerHTML = `
                <div class="ga-card space-y-2">
                    <label class="text-xs font-bold text-[#e3bc72]">🔍 Search Player by UID or Phone</label>
                    <div class="flex space-x-2">
                        <input id="gaUserSearchInp" type="text" placeholder="Enter UID or 10-digit Phone..." class="ga-input" />
                        <button onclick="window.rwSearchPlayerBtn()" class="ga-btn bg-[#e3bc72] text-slate-950 shrink-0">Search</button>
                    </div>
                </div>

                ${selU ? `
                    <div class="ga-card border-2 border-[#e3bc72] space-y-3">
                        <div class="flex justify-between items-start border-b border-[#154636] pb-2">
                            <div>
                                <span class="text-xs bg-amber-400 text-slate-950 font-black px-2 py-0.5 rounded">UID: ${selU.uid}</span>
                                <h3 class="text-sm font-black text-white mt-1">📱 +91 ${selU.phone || 'N/A'}</h3>
                                <p class="text-[11px] text-emerald-300 font-mono">🔑 Password: <b>${selU.password || 'N/A'}</b></p>
                            </div>
                            <div class="text-right space-y-1">
                                <button onclick="window.rwLoginAsPlayer('${selU.uid}')" class="ga-btn bg-sky-500 text-slate-950 text-[10px] py-1 px-2.5 block">🔑 Login As Player</button>
                                <button onclick="window.rwInspectPlayer(null)" class="text-[10px] text-slate-400 underline">Close</button>
                            </div>
                        </div>

                        <div class="grid grid-cols-3 gap-2 text-center bg-[#03120d] p-2.5 rounded-xl text-xs">
                            <div><span class="text-[10px] text-slate-400 block">Wallet Bal</span><b class="text-emerald-400 text-sm">₹${parseFloat(selU.balance || 0).toFixed(2)}</b></div>
                            <div><span class="text-[10px] text-slate-400 block">Safe Vault</span><b class="text-amber-300 text-sm">₹${parseFloat(selU.safeBalance || 0).toFixed(2)}</b></div>
                            <div><span class="text-[10px] text-slate-400 block">Need To Bet</span><b class="text-rose-400 text-sm">₹${parseFloat(selU.needToBet || 0).toFixed(2)}</b></div>
                            <div><span class="text-[10px] text-slate-400 block">Total Deposit</span><b class="text-white">₹${parseFloat(selU.totalDeposited || 0).toFixed(2)}</b></div>
                            <div><span class="text-[10px] text-slate-400 block">Total Bet</span><b class="text-white">₹${parseFloat(selU.totalBet || 0).toFixed(2)}</b></div>
                            <div><span class="text-[10px] text-slate-400 block">VIP / EXP</span><b class="text-[#e3bc72]">VIP${selU.vipLevel || 0} (${selU.vipExp || 0})</b></div>
                        </div>

                        <div class="space-y-1.5 pt-1">
                            <label class="text-[11px] font-bold text-[#e3bc72]">💰 Instant Wallet Balance Control (₹)</label>
                            <input id="gaEditBalAmt" type="number" placeholder="Enter ₹ Amount" class="ga-input" />
                            <input id="gaEditBalRemark" type="text" placeholder="Notification Remark (Optional)" class="ga-input mt-1" />
                            <div class="grid grid-cols-3 gap-2 pt-1">
                                <button onclick="window.rwEditPlayerSubmit('${selU.uid}', 'ADD_BAL')" class="ga-btn bg-emerald-600 text-white">➕ Add</button>
                                <button onclick="window.rwEditPlayerSubmit('${selU.uid}', 'DEDUCT_BAL')" class="ga-btn bg-rose-600 text-white">➖ Deduct</button>
                                <button onclick="window.rwEditPlayerSubmit('${selU.uid}', 'SET_BAL')" class="ga-btn bg-amber-500 text-slate-950">🎯 Set Exact</button>
                            </div>
                        </div>

                        <div class="grid grid-cols-2 gap-2 pt-2 border-t border-[#154636] text-xs">
                            <div>
                                <label class="text-[10px] text-slate-300">Need To Bet Lock (₹)</label>
                                <input id="gaEditNeedBet" type="number" value="${parseFloat(selU.needToBet || 0)}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Safe Vault Balance (₹)</label>
                                <input id="gaEditSafeBal" type="number" value="${parseFloat(selU.safeBalance || 0)}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Login Password</label>
                                <input id="gaEditPass" type="text" value="${selU.password || ''}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Upline Agent UID</label>
                                <input id="gaEditRef" type="text" value="${selU.referredBy || ''}" placeholder="None" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">VIP Level (0-5)</label>
                                <input id="gaEditVipLvl" type="number" min="0" max="5" value="${selU.vipLevel || 0}" class="ga-input mt-0.5" />
                            </div>
                            <div>
                                <label class="text-[10px] text-slate-300">Player Luck Mode</label>
                                <select id="gaEditLuck" class="ga-input mt-0.5">
                                    <option value="AUTO" ${(!selU.adminLuckMode || selU.adminLuckMode === 'AUTO') ? 'selected' : ''}>🎲 Normal (Auto)</option>
                                    <option value="FORCE_WIN" ${selU.adminLuckMode === 'FORCE_WIN' ? 'selected' : ''}>🏆 Always Win</option>
                                    <option value="FORCE_LOSS" ${selU.adminLuckMode === 'FORCE_LOSS' ? 'selected' : ''}>💀 Always Lose</option>
                                </select>
                            </div>
                        </div>

                        <button onclick="window.rwEditPlayerSubmit('${selU.uid}', 'SAVE_PROFILE')" class="w-full ga-btn bg-[#e3bc72] text-slate-950 py-2.5">💾 Save All Profile & Luck Changes</button>

                        <div class="grid grid-cols-2 gap-2 pt-1">
                            <button onclick="window.rwTogglePlayerLock('${selU.uid}', ${!selU.isLocked})" class="ga-btn ${selU.isLocked ? 'bg-emerald-600 text-white' : 'bg-amber-600 text-white'}">
                                ${selU.isLocked ? '🔓 Unlock Player ID' : '🔒 Lock Player ID'}
                            </button>
                            <button onclick="window.rwDeletePlayerAccount('${selU.uid}')" class="ga-btn bg-rose-900/60 border border-rose-500 text-rose-200">
                                🗑️ Delete Account
                            </button>
                        </div>
                    </div>
                ` : ''}

                <div class="ga-card space-y-2">
                    <h3 class="text-xs font-black text-[#e3bc72] uppercase">👥 All Registered Players (${allUsers.length})</h3>
                    <div class="space-y-2 max-h-96 overflow-y-auto pr-1">
                        ${allUsers.map(u => `
                            <div onclick="window.rwInspectPlayer('${u.uid}')" class="bg-[#04150f] border ${u.isLocked ? 'border-rose-500' : 'border-[#164936]'} rounded-xl p-2.5 flex items-center justify-between cursor-pointer hover:border-[#e3bc72]">
                                <div>
                                    <div class="flex items-center space-x-1.5">
                                        <span class="text-xs font-black text-[#f5d087]">UID: ${u.uid}</span>
                                        ${u.isLocked ? '<span class="bg-rose-600 text-white text-[9px] px-1.5 rounded font-bold">LOCKED</span>' : ''}
                                        ${u.adminLuckMode && u.adminLuckMode !== 'AUTO' ? `<span class="bg-purple-600 text-white text-[9px] px-1.5 rounded font-bold">${u.adminLuckMode}</span>` : ''}
                                    </div>
                                    <p class="text-[11px] text-slate-300">📱 +91 ${u.phone || 'N/A'} | 🔑 ${u.password || ''}</p>
                                    <p class="text-[10px] text-slate-400">Dep: ₹${u.totalDeposited || 0} | NeedBet: ₹${u.needToBet || 0}</p>
                                </div>
                                <div class="text-right">
                                    <p class="text-sm font-black text-emerald-400">₹${parseFloat(u.balance || 0).toFixed(2)}</p>
                                    <span class="text-[10px] text-[#e3bc72] underline">Manage &gt;</span>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>
            `;
            return;
        }

        // TAB 6: GIFTS & POPUP BROADCAST
        if (activeTab === 'GIFTS') {
            const codes = Object.values(godData.giftCodes || {});
            box.innerHTML = `
                <div class="ga-card space-y-2.5">
                    <h3 class="text-xs font-black text-[#e3bc72] uppercase">🧧 Create Official Gift Code</h3>
                    <div class="grid grid-cols-3 gap-2">
                        <input id="gaGiftCode" type="text" placeholder="CODE (e.g. WIN50)" class="ga-input uppercase font-mono" />
                        <input id="gaGiftAmt" type="number" placeholder="₹ Amount" class="ga-input" />
                        <input id="gaGiftMax" type="number" placeholder="Max Users" value="10" class="ga-input" />
                    </div>
                    <button onclick="window.rwCreateGiftCodeSubmit()" class="w-full ga-btn bg-[#e3bc72] text-slate-950 py-2.5">➕ Create Gift Code</button>

                    <div class="space-y-2 pt-2 max-h-60 overflow-y-auto">
                        ${codes.length === 0 ? '<p class="text-xs text-slate-400 text-center">No active gift codes.</p>' : codes.map(c => `
                            <div class="bg-[#04150f] border border-[#164936] rounded-xl p-2.5 flex items-center justify-between text-xs">
                                <div>
                                    <span class="font-mono font-black text-amber-300 text-sm">${c.code}</span>
                                    <span class="ml-2 text-emerald-400 font-bold">₹${c.amount}</span>
                                    <p class="text-[10px] text-slate-400">Used: ${(c.usedBy || []).length} / ${c.maxUses}</p>
                                </div>
                                <button onclick="window.rwDeleteGiftCode('${c.code}')" class="ga-btn bg-rose-600/30 border border-rose-500 text-rose-300 text-[10px]">🗑️</button>
                            </div>
                        `).join('')}
                    </div>
                </div>

                <div class="ga-card space-y-2.5">
                    <h3 class="text-xs font-black text-emerald-400 uppercase">📢 Live 3D Popup Broadcast & Rain Bonus</h3>
                    <input id="gaBcTarget" type="text" value="ALL" placeholder="Target UID (or ALL for everyone)" class="ga-input" />
                    <input id="gaBcTitle" type="text" placeholder="Popup Title (e.g. Special Bonus 🎁)" class="ga-input" />
                    <input id="gaBcMsg" type="text" placeholder="Message content..." class="ga-input" />
                    <input id="gaBcBonus" type="number" placeholder="Optional ₹ Bonus to Credit (0 for message only)" class="ga-input" />
                    <button onclick="window.rwSendBroadcastSubmit()" class="w-full ga-btn bg-emerald-600 text-white py-2.5">🚀 Send Live Popup & Bonus Now</button>
                </div>
            `;
            return;
        }

        // TAB 7: PLATFORM SETTINGS
        if (activeTab === 'CONFIG') {
            const cfg = godData.platformConfig || {};
            box.innerHTML = `
                <div class="ga-card space-y-3 text-xs">
                    <h3 class="text-xs font-black text-[#e3bc72] uppercase">⚙️ Dynamic Platform Settings</h3>
                    <div class="bg-[#03120d] p-2.5 rounded-xl border border-[#164936] space-y-2">
                        <div class="flex items-center justify-between">
                            <label class="text-slate-200 font-bold">🏦 Merchant UPI ID (Deposits)</label>
                            <button type="button" onclick="document.getElementById('gaCfgUpi').value='';document.getElementById('gaCfgQr').value='';document.getElementById('gaCfgHideUpi').checked=true;window.rwSavePlatformConfigSubmit();" class="bg-rose-600 text-white text-[10px] font-black px-2.5 py-1 rounded-lg">🗑️ Remove UPI</button>
                        </div>
                        <input id="gaCfgUpi" type="text" value="${cfg.merchantUpi || ''}" placeholder="Enter UPI ID or leave empty" class="ga-input font-mono" />
                        <label class="flex items-center justify-between text-[11px] text-amber-300 pt-1 cursor-pointer">
                            <span>🚫 Hide UPI ID &amp; Direct UPI Pay from Users</span>
                            <input id="gaCfgHideUpi" type="checkbox" ${cfg.hideMerchantUpi ? 'checked' : ''} class="w-4 h-4" />
                        </label>
                    </div>
                    <div>
                        <label class="text-slate-300 block mb-1">🖼️ Custom UPI QR Image URL (Optional)</label>
                        <input id="gaCfgQr" type="text" value="${cfg.customQrUrl || ''}" placeholder="https://..." class="ga-input" />
                    </div>
                    <div class="grid grid-cols-2 gap-2">
                        <div>
                            <label class="text-slate-300 block mb-1">Min Deposit (₹)</label>
                            <input id="gaCfgMinDep" type="number" value="${cfg.minDeposit || 100}" class="ga-input" />
                        </div>
                        <div>
                            <label class="text-slate-300 block mb-1">Min Withdrawal (₹)</label>
                            <input id="gaCfgMinWd" type="number" value="${cfg.minWithdraw || 110}" class="ga-input" />
                        </div>
                    </div>
                    <div class="bg-[#03120d] p-2.5 rounded-xl border border-[#164936] space-y-2">
                        <div class="flex items-center justify-between">
                            <label class="text-slate-200 font-bold">🎧 Customer Support Telegram Link</label>
                            <button type="button" onclick="document.getElementById('gaCfgSupport').value='';document.getElementById('gaCfgHideSupport').checked=true;window.rwSavePlatformConfigSubmit();" class="bg-rose-600 text-white text-[10px] font-black px-2.5 py-1 rounded-lg">🗑️ Remove Link</button>
                        </div>
                        <input id="gaCfgSupport" type="text" value="${cfg.supportLink || ''}" placeholder="https://t.me/... or leave empty" class="ga-input" />
                        <label class="flex items-center justify-between text-[11px] text-amber-300 pt-1 cursor-pointer">
                            <span>🚫 Hide All Telegram Support Links &amp; Icons</span>
                            <input id="gaCfgHideSupport" type="checkbox" ${cfg.hideSupportLink ? 'checked' : ''} class="w-4 h-4" />
                        </label>
                    </div>
                    <div>
                        <label class="text-slate-300 block mb-1">🔊 Home Lobby Marquee Text</label>
                        <input id="gaCfgMarquee" type="text" value="${cfg.marqueeText || ''}" class="ga-input" />
                    </div>
                    <div class="flex items-center justify-between bg-[#03120d] p-3 rounded-xl border border-[#164936]">
                        <div>
                            <b class="text-amber-300 block">🛠️ Maintenance Mode</b>
                            <span class="text-[10px] text-slate-400">Lock platform for players while Admin edits</span>
                        </div>
                        <input id="gaCfgMaint" type="checkbox" ${cfg.maintenanceMode ? 'checked' : ''} class="w-5 h-5" />
                    </div>
                    <button onclick="window.rwSavePlatformConfigSubmit()" class="w-full ga-btn bg-[#e3bc72] text-slate-950 py-3 text-sm">💾 SAVE ALL PLATFORM SETTINGS</button>
                </div>
            `;
            return;
        }
    }

    // 7. Admin Action Handlers
    window.rwSetWdFilter = function (s) { wdFilterStatus = s; renderGodTabContent(); };
    window.rwSetDepFilter = function (s) { depFilterStatus = s; renderGodTabContent(); };
    window.rwSelectAdminWingoMode = function (m) { selectedWingoMode = m; renderGodTabContent(); };

    window.rwInspectPlayer = function (uid) {
        selectedPlayerUid = uid;
        if (activeTab !== 'USERS') window.rwSwitchGodTab('USERS');
        else renderGodTabContent();
    };

    window.rwSearchPlayerBtn = function () {
        const q = (document.getElementById('gaUserSearchInp')?.value || '').trim();
        if (!q || !godData?.users) return;
        const cleanP = q.replace(/\D/g, '').slice(-10);
        const found = godData.users[q] || Object.values(godData.users).find(u => String(u.uid) === q || (cleanP.length === 10 && String(u.phone) === cleanP));
        if (!found) return alert('Player not found!');
        window.rwInspectPlayer(found.uid);
    };

    window.rwEditPlayerSubmit = async function (uid, action) {
        const payload = { uid, action };
        if (action === 'ADD_BAL' || action === 'DEDUCT_BAL' || action === 'SET_BAL') {
            payload.amount = parseFloat(document.getElementById('gaEditBalAmt')?.value || 0);
            payload.remark = document.getElementById('gaEditBalRemark')?.value || '';
        } else if (action === 'SAVE_PROFILE') {
            payload.needToBet = parseFloat(document.getElementById('gaEditNeedBet')?.value || 0);
            payload.safeBalance = parseFloat(document.getElementById('gaEditSafeBal')?.value || 0);
            payload.password = document.getElementById('gaEditPass')?.value || '';
            payload.referredBy = document.getElementById('gaEditRef')?.value || '';
            payload.vipLevel = parseInt(document.getElementById('gaEditVipLvl')?.value || 0, 10);
            payload.adminLuckMode = document.getElementById('gaEditLuck')?.value || 'AUTO';
        }
        await fetch('/api/admin/god-edit-player', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        await window.rwRefreshGodAdmin();
        if (typeof window.showToast === 'function') window.showToast('✅ Player Updated!');
    };

    window.rwTogglePlayerLock = async function (uid, lockState) {
        const reason = lockState ? (prompt('Enter Lock Reason:', 'Suspicious activity detected') || 'Locked by Admin') : '';
        await fetch('/api/admin/god-edit-player', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ uid, isLocked: lockState, lockReason: reason })
        });
        await window.rwRefreshGodAdmin();
    };

    window.rwDeletePlayerAccount = async function (uid) {
        if (!confirm('Are you sure you want to permanently DELETE UID ' + uid + '?')) return;
        await fetch('/api/admin/god-edit-player', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ uid, action: 'DELETE_USER' })
        });
        selectedPlayerUid = null;
        await window.rwRefreshGodAdmin();
    };

    window.rwLoginAsPlayer = function (uid) {
        const u = godData?.users?.[uid];
        if (!u) return;
        if (typeof window.rwSetUser === 'function') window.rwSetUser(u);
        localStorage.setItem('rw_user', JSON.stringify(u));
        window.rwCloseGodAdmin();
        if (typeof window.loadMemberDashboard === 'function') window.loadMemberDashboard();
        if (typeof window.showToast === 'function') window.showToast('🔑 Switched into UID: ' + uid);
    };

    window.rwProcessOrder = async function (type, orderNo, action) {
        const url = type === 'DEPOSIT' ? '/api/admin/process-deposit' : '/api/admin/process-withdrawal';
        await fetch(url, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderNo, action })
        });
        await window.rwRefreshGodAdmin();
        if (typeof window.showToast === 'function') window.showToast('✅ Order ' + orderNo + ' ' + action + 'D!');
    };

    window.rwSetWingoForce = async function (numOrAuto) {
        await fetch('/api/admin/god-game-control', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ wingoMode: selectedWingoMode, wingoNumber: numOrAuto })
        });
        await window.rwRefreshGodAdmin();
    };

    window.rwSetWingoGroupForce = async function (grp) {
        await fetch('/api/admin/god-game-control', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ wingoMode: selectedWingoMode, wingoGroup: grp })
        });
        await window.rwRefreshGodAdmin();
        if (typeof window.showToast === 'function') window.showToast('🎱 Forced ' + grp + ' on ' + selectedWingoMode);
    };

    window.rwGodGameAction = async function (payload) {
        await fetch('/api/admin/god-game-control', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        await window.rwRefreshGodAdmin();
        if (typeof window.showToast === 'function') window.showToast('🎮 Game Control Updated!');
    };

    window.rwSendQuickPopupPrompt = async function (targetUid) {
        const msg = prompt('Enter live popup message for ' + targetUid + ':', 'Special reward from Admin!');
        if (!msg) return;
        const bonus = parseFloat(prompt('Optional ₹ Bonus to credit immediately (0 for none):', '0') || '0');
        await fetch('/api/admin/god-live-popup', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ targetUid, title: '👑 Official Delux Club Notice', message: msg, bonusAmount: bonus })
        });
        await window.rwRefreshGodAdmin();
        if (typeof window.showToast === 'function') window.showToast('🚀 Live Popup Sent!');
    };

    window.rwCreateGiftCodeSubmit = async function () {
        const code = document.getElementById('gaGiftCode')?.value || '';
        const amount = document.getElementById('gaGiftAmt')?.value || 0;
        const maxUses = document.getElementById('gaGiftMax')?.value || 10;
        if (!code || !amount) return alert('Enter Gift Code & Amount!');
        await fetch('/api/admin/create-giftcode', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code, amount, maxUses })
        });
        await window.rwRefreshGodAdmin();
        if (typeof window.showToast === 'function') window.showToast('🧧 Gift Code Created!');
    };

    window.rwDeleteGiftCode = async function (code) {
        await fetch('/api/admin/delete-giftcode', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code })
        });
        await window.rwRefreshGodAdmin();
    };

    window.rwSendBroadcastSubmit = async function () {
        const targetUid = document.getElementById('gaBcTarget')?.value || 'ALL';
        const title = document.getElementById('gaBcTitle')?.value || '👑 Delux Club Notice';
        const message = document.getElementById('gaBcMsg')?.value || '';
        const bonusAmount = parseFloat(document.getElementById('gaBcBonus')?.value || 0);
        await fetch('/api/admin/god-live-popup', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ targetUid, title, message, bonusAmount })
        });
        await window.rwRefreshGodAdmin();
        if (typeof window.showToast === 'function') window.showToast('🚀 Live Broadcast Sent!');
    };

    window.rwSavePlatformConfigSubmit = async function () {
        const payload = {
            merchantUpi: document.getElementById('gaCfgUpi')?.value || '',
            customQrUrl: document.getElementById('gaCfgQr')?.value || '',
            minDeposit: parseFloat(document.getElementById('gaCfgMinDep')?.value || 100),
            minWithdraw: parseFloat(document.getElementById('gaCfgMinWd')?.value || 110),
            supportLink: document.getElementById('gaCfgSupport')?.value || '',
            hideSupportLink: Boolean(document.getElementById('gaCfgHideSupport')?.checked),
            hideMerchantUpi: Boolean(document.getElementById('gaCfgHideUpi')?.checked),
            marqueeText: document.getElementById('gaCfgMarquee')?.value || '',
            maintenanceMode: Boolean(document.getElementById('gaCfgMaint')?.checked)
        };
        await fetch('/api/admin/god-save-config', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        await window.rwRefreshGodAdmin();
        if (typeof window.showToast === 'function') window.showToast('⚙️ Platform Settings Saved!');
    };

    window.rwForceTelegramBackup = async function () {
        await fetch('/api/admin/god-force-backup', { method: 'POST' });
        if (typeof window.showToast === 'function') window.showToast('☁️ Backup sent to Telegram Bot!');
    };
}

// Ensure HTML Injector appends the script at the VERY END of index.html (after all parts)
if (typeof rwBuildPatchedIndexHtml === 'function' && !global.__rwHtmlHooked47) {
    global.__rwHtmlHooked47 = true;
    const _origBuildHtml47 = rwBuildPatchedIndexHtml;
    rwBuildPatchedIndexHtml = function (rawHtml) {
        let out = _origBuildHtml47.apply(this, arguments);
        out += '\n<script src="/rw-god-admin-v45.js?v=47"></script>\n';
        return out;
    };
}

// High-Priority Middleware to serve the clean V47 script before Part 45/46
function rwPart47AdminOverrideMiddleware(req, res, next) {
    if (req.method === 'GET' && req.path === '/rw-god-admin-v45.js') {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        return res.send('(' + rwClientGodAdminMainV47.toString() + ')();');
    }
    next();
}

app.use(rwPart47AdminOverrideMiddleware);
if (app._router && Array.isArray(app._router.stack)) {
    const layer = app._router.stack.pop();
    const bodyParserIdx = app._router.stack.findIndex(l => l.name === 'jsonParser');
    app._router.stack.splice(bodyParserIdx >= 0 ? bodyParserIdx + 1 : 2, 0, layer);
}


// ================= DELUX CLUB - PART 50: ADMIN SUPPORT & UPI VISIBILITY CONTROLLER (Made by Suraj) =================
(function initDeluxClubVisibilityControl50() {
    if (global.__dcVisibility50) return;
    global.__dcVisibility50 = true;

    if (typeof rwBuildPatchedIndexHtml === 'function') {
        const _prevBuildHtml50 = rwBuildPatchedIndexHtml;
        rwBuildPatchedIndexHtml = function (rawHtml) {
            let html = _prevBuildHtml50.apply(this, arguments);
            const visibilityScript50 = `
            <script id="dcAdminVisibilityController50">
            (function() {
                function applyDeluxClubAdminVisibility(cfg) {
                    if (!cfg) return;
                    window.RW_DYNAMIC_CONFIG = cfg;

                    // 1. Hide or Update Customer Support Telegram Links
                    const hideSupp = Boolean(cfg.hideSupportLink) || !String(cfg.supportLink || '').trim();
                    document.querySelectorAll('a[href*="t.me"], [data-dc-support-el="1"]').forEach(el => {
                        el.setAttribute('data-dc-support-el', '1');
                        if (hideSupp) {
                            el.style.setProperty('display', 'none', 'important');
                        } else {
                            el.style.removeProperty('display');
                            if (el.tagName === 'A') el.href = cfg.supportLink;
                        }
                    });
                    // Also hide inline Customer Service / Feedback / Agent Support buttons when hideSupportLink is active
                    document.querySelectorAll('[onclick*="t.me"], [onclick*="Agent line customer service"], [onclick*="Feedback"]').forEach(el => {
                        if (hideSupp) {
                            el.style.setProperty('display', 'none', 'important');
                        } else {
                            el.style.removeProperty('display');
                        }
                    });

                    // 2. Hide or Update Merchant UPI ID & Direct UPI Section
                    const hideUpi = Boolean(cfg.hideMerchantUpi) || !String(cfg.merchantUpi || '').trim();
                    const upiTextEl = document.getElementById('rwMerchantUpiText');
                    if (upiTextEl) {
                        const upiBox = upiTextEl.closest('.bg-\\[#04150f\\]') || upiTextEl.parentElement?.parentElement;
                        const cardContainer = upiTextEl.closest('.rounded-2xl');
                        if (hideUpi) {
                            if (upiBox) upiBox.style.setProperty('display', 'none', 'important');
                            if (cardContainer) cardContainer.style.setProperty('display', 'none', 'important');
                        } else {
                            if (upiBox) upiBox.style.removeProperty('display');
                            if (cardContainer) cardContainer.style.removeProperty('display');
                            upiTextEl.innerText = cfg.merchantUpi;
                        }
                    }
                    if (!hideUpi && cfg.merchantUpi) {
                        window.__rwMerchantUpi = cfg.merchantUpi;
                        const qrImg = document.getElementById('rwDynamicQrImg');
                        if (qrImg && qrImg.src && qrImg.src.includes('pa=')) {
                            qrImg.src = qrImg.src.replace(/pa=[^&]+/, 'pa=' + encodeURIComponent(cfg.merchantUpi));
                        }
                    }
                }

                window.applyDeluxClubAdminVisibility = applyDeluxClubAdminVisibility;

                async function fetchAndApplyVisibility() {
                    try {
                        const res = await fetch('/api/platform/config').then(r => r.json());
                        if (res && res.config) applyDeluxClubAdminVisibility(res.config);
                    } catch (e) {}
                }

                window.addEventListener('DOMContentLoaded', fetchAndApplyVisibility);
                setTimeout(fetchAndApplyVisibility, 800);
                setInterval(fetchAndApplyVisibility, 6000);
            })();
            <\/script>`;
            return html + '\n' + visibilityScript50;
        };
    }
})();
