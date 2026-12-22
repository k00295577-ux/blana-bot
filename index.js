'use strict';

const TelegramBot = require('node-telegram-bot-api');

// =========================
// إعدادات بلانا
// =========================
const TOKEN = process.env.BOT_TOKEN;
const GROQ_API_KEY = process.env.GROQ_API_KEY;
const GROQ_MODEL = 'openai/gpt-oss-120b';
const OWNER_ID = 8988818322;
const STICKER_SET_NAME = 'mlsqat_KAMARA_by_fStikBot';

if (!TOKEN) throw new Error('BOT_TOKEN is missing');

const bot = new TelegramBot(TOKEN, { polling: true });

// كل البيانات التالية مؤقتة في الذاكرة RAM، وقد تضيع عند إعادة تشغيل الخدمة.
const tournaments = new Map();
const organizers = new Set();
const chatMemories = new Map();
const playerXP = new Map();
const lastStickerTime = new Map();
const aiBusy = new Set();
let blanaStickers = [];

// =========================
// أدوات عامة
// =========================
function makeId() {
  return `${Date.now()}${Math.floor(Math.random() * 100000).toString().padStart(5, '0')}`;
}

function getTournament(chatId) {
  return tournaments.get(String(chatId)) || null;
}

function isOwner(msg) {
  return Boolean(msg && msg.from && msg.from.id === OWNER_ID);
}

function isOrganizer(msg) {
  return isOwner(msg) || Boolean(msg && msg.from && organizers.has(msg.from.id));
}

function send(chatId, message, options = {}) {
  return bot.sendMessage(chatId, message, options).catch((error) => {
    console.error('Telegram send error:', error.message);
    return null;
  });
}

function findTeam(t, name) {
  const normalized = String(name || '').trim().toLocaleLowerCase();
  return t.teams.find((team) => team.name.toLocaleLowerCase() === normalized) || null;
}

function playerTeam(t, userId) {
  return t.teams.find((team) => team.players.some((player) => player.id === userId)) || null;
}

function teamName(t, id) {
  if (!id) return 'بانتظار التأهل';
  const team = t.teams.find((item) => item.id === id);
  return team ? team.name : 'فريق غير موجود';
}

function getPlayerName(user) {
  return [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username || `لاعب ${user.id}`;
}

function getPlayerLevel(xp) {
  if (xp >= 5000) return 'إمبراطور MLBB';
  if (xp >= 2500) return 'ملك الماب';
  if (xp >= 1200) return 'أسطورة';
  if (xp >= 500) return 'محترف';
  if (xp >= 150) return 'مقاتل';
  return 'مبتدئ';
}

function addPlayerXP(userId, amount) {
  const current = playerXP.get(userId) || 0;
  playerXP.set(userId, Math.max(0, current + amount));
  return playerXP.get(userId);
}

function getChatMemory(userId) {
  if (!chatMemories.has(userId)) chatMemories.set(userId, []);
  return chatMemories.get(userId);
}

function isTeamCaptain(team, userId) {
  return Boolean(team && team.captainId === userId);
}

function isTournamentAdmin(msg, t) {
  return isOwner(msg) || (t && (t.owner === msg.from?.id || organizers.has(msg.from?.id)));
}

function findMatchByNumber(t, number) {
  if (!t || !Array.isArray(t.rounds)) return null;
  for (let roundIndex = 0; roundIndex < t.rounds.length; roundIndex++) {
    const match = t.rounds[roundIndex].find((item) => item.number === Number(number));
    if (match) return { match, roundIndex };
  }
  return null;
}

function getChampion(t) {
  if (!t || !t.rounds.length) return null;
  const finalRound = t.rounds[t.rounds.length - 1];
  const finalMatch = finalRound && finalRound[0];
  return finalMatch && finalMatch.status === 'done' ? finalMatch.winner : null;
}

// =========================
// خروج المغلوب (Single Elimination)
// =========================
function nextPowerOfTwo(number) {
  let size = 1;
  while (size < number) size *= 2;
  return size;
}

function isTerminal(match) {
  return Boolean(match && ['done', 'bye'].includes(match.status));
}

// لا نعيد كتابة مباراة تم اعتمادها أو تنتظر اعتماد النتيجة.
function propagateRounds(rounds) {
  for (let roundIndex = 1; roundIndex < rounds.length; roundIndex++) {
    const previous = rounds[roundIndex - 1];
    const currentRound = rounds[roundIndex];

    for (let index = 0; index < currentRound.length; index++) {
      const current = currentRound[index];
      if (current.status === 'done' || current.status === 'awaiting_approval') continue;

      const left = previous[index * 2];
      const right = previous[index * 2 + 1];
      if (!isTerminal(left) || !isTerminal(right)) continue;

      current.a = left.winner || null;
      current.b = right.winner || null;
      current.winner = null;
      current.pendingResult = null;

      if (current.a && current.b) {
        current.status = 'pending';
      } else if (current.a || current.b) {
        current.winner = current.a || current.b;
        current.status = 'bye';
      } else {
        current.status = 'waiting';
      }
    }
  }
}

function createBracket(teams) {
  const shuffled = [...teams];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  const size = nextPowerOfTwo(shuffled.length);
  const byeCount = size - shuffled.length;
  const firstRound = [];
  let cursor = 0;

  // نعطي الفرق الأولى إعفاءات فردية، ثم نوزع بقية الفرق في مباريات كاملة.
  for (let i = 0; i < byeCount; i++) {
    const team = shuffled[cursor++];
    firstRound.push({ id: makeId(), number: 0, a: team.id, b: null, winner: team.id, status: 'bye', pendingResult: null });
  }
  while (cursor < shuffled.length) {
    const a = shuffled[cursor++];
    const b = shuffled[cursor++];
    firstRound.push({ id: makeId(), number: 0, a: a.id, b: b.id, winner: null, status: 'pending', pendingResult: null });
  }

  const rounds = [firstRound];
  let count = firstRound.length;
  while (count > 1) {
    count = count / 2;
    rounds.push(Array.from({ length: count }, () => ({
      id: makeId(), number: 0, a: null, b: null, winner: null,
      status: 'waiting', pendingResult: null
    })));
  }

  let matchNumber = 1;
  for (const round of rounds) {
    for (const match of round) match.number = matchNumber++;
  }

  propagateRounds(rounds);
  return rounds;
}

function formatMatch(t, match, roundIndex) {
  const statusText = {
    pending: 'بانتظار النتيجة',
    waiting: 'بانتظار التأهل',
    awaiting_approval: 'النتيجة بانتظار الاعتماد',
    done: 'انتهت',
    bye: 'تأهل تلقائي'
  }[match.status] || match.status;

  let line = `#${match.number} | ${teamName(t, match.a)} × ${teamName(t, match.b)} — ${statusText}`;
  if (match.status === 'done') line += `\n🏆 الفائز: ${teamName(t, match.winner)}`;
  if (match.status === 'awaiting_approval' && match.pendingResult) {
    line += `\n⏳ المقترح: ${teamName(t, match.pendingResult.winnerId)} يفوز على ${teamName(t, match.pendingResult.loserId)}`;
  }
  return line;
}// =========================
// أوامر البداية والقائمة
// =========================
bot.onText(/^\/start(?:@\w+)?$/, (msg) => {
  send(msg.chat.id,
    '🌸 أهلاً بيك! أنا بلانا، صاحبتك الرقمية ومديرة البطولات.\n' +
    '🎮 متخصصة في Mobile Legends: Bang Bang.\n\n' +
    'اكتب /menu عشان تشوف الأوامر.'
  );
});

bot.onText(/^\/menu(?:@\w+)?$/, (msg) => {
  send(msg.chat.id,
    '🌸 قائمة بلانا\n\n' +
    '👥 أوامر اللاعبين:\n' +
    '/team اسم_الفريق - إنشاء فريق\n' +
    '/jointeam اسم_الفريق - الانضمام لفريق\n' +
    '/leave - مغادرة الفريق\n' +
    '/teams - عرض الفرق\n' +
    '/players - عرض اللاعبين\n' +
    '/roster - تشكيلتك\n' +
    '/confirm - تأكيد الفريق\n' +
    '/captain ID - تغيير القائد\n' +
    '/substitute ID - تبديل الاحتياطي\n' +
    '/dispute السبب - تقديم اعتراض\n\n' +
    '🏆 أوامر البطولة:\n' +
    '/tour اسم_البطولة\n' +
    '/start_tournament - بدء البطولة\n' +
    '/matches - المباريات\n' +
    '/result رقم_المباراة 1 أو 2\n' +
    '/rules - القوانين\n\n' +
    '💬 أوامر إضافية:\n' +
    '/chat كلامك - الونسة\n' +
    '/forget - مسح ذاكرة الونسة\n' +
    '/tips - نصائح MLBB\n' +
    '/xp - نقاطك ومستواك\n\n' +
    '🔐 أوامر المنظم والمالك:\n' +
    '/setrules القوانين\n' +
    '/remove_team اسم_الفريق\n' +
    '/disputes - الاعتراضات\n' +
    '/resolve رقم accept أو reject\n' +
    '/addorganizer ID\n' +
    '/removeorganizer ID\n' +
    '/admin - قائمة الإدارة\n' +
    '/reset - إعادة ضبط البطولة'
  );
});

// =========================
// إنشاء بطولة
// =========================
bot.onText(/^\/tour(?:@\w+)?(?:\s+(.+))?$/, (msg, match) => {
  if (!isOrganizer(msg)) {
    return send(msg.chat.id, '⛔ الأمر ده للمنظمين فقط.');
  }

  if (getTournament(msg.chat.id)) {
    return send(msg.chat.id, '⚠️ في بطولة موجودة بالفعل. استخدم /reset أولاً لو داير تبدأ من جديد.');
  }

  const name = (match[1] || '').trim();
  if (!name) {
    return send(msg.chat.id, 'اكتب اسم البطولة بعد الأمر.\nمثال: /tour كأس بلانا');
  }

  tournaments.set(String(msg.chat.id), {
    name,
    owner: msg.from.id,
    teams: [],
    rounds: [],
    started: false,
    champion: null,
    disputes: [],
    rules: 'كل فريق 5 لاعبين أساسيين ولاعب احتياطي واحد. البطولة خروج المغلوب.',
    createdAt: Date.now()
  });

  send(msg.chat.id,
    `🏆 تم إنشاء البطولة بنجاح!\n\n` +
    `🎮 الاسم: ${name}\n` +
    '👥 كل فريق يحتاج 6 لاعبين.\n' +
    '📋 ابدأوا تسجيل الفرق بالأمر /team اسم_الفريق'
  );
});

// =========================
// إنشاء فريق
// =========================
bot.onText(/^\/team(?:@\w+)?(?:\s+(.+))?$/, (msg, match) => {
  const t = getTournament(msg.chat.id);
  if (!t) return send(msg.chat.id, 'ما في بطولة حالياً. المنظم يبدأها بالأمر /tour.');

  if (t.started) return send(msg.chat.id, '🔒 التسجيل مقفول، البطولة بدأت.');

  const name = (match[1] || '').trim();
  if (!name) return send(msg.chat.id, 'اكتب اسم الفريق.\nمثال: /team الصقور');

  if (name.length > 30) return send(msg.chat.id, 'اسم الفريق طويل. الحد الأقصى 30 حرف.');

  if (playerTeam(t, msg.from.id)) {
    return send(msg.chat.id, 'إنت مسجل في فريق بالفعل. غادر فريقك أولاً لو داير تغير.');
  }

  if (findTeam(t, name)) return send(msg.chat.id, 'الاسم ده مستخدم لفريق تاني.');

  const team = {
    id: makeId(),
    name,
    captainId: msg.from.id,
    confirmed: false,
    players: [{
      id: msg.from.id,
      name: getPlayerName(msg.from),
      role: 'starter'
    }]
  };

  t.teams.push(team);

  send(msg.chat.id,
    `🎉 تم إنشاء فريق ${name}!\n` +
    `👑 القائد: ${getPlayerName(msg.from)}\n` +
    '👥 باقي 5 أماكن. استخدم /jointeam اسم_الفريق لدعوة اللاعبين.'
  );
});

// =========================
// الانضمام لفريق
// =========================
bot.onText(/^\/jointeam(?:@\w+)?(?:\s+(.+))?$/, (msg, match) => {
  const t = getTournament(msg.chat.id);
  if (!t) return send(msg.chat.id, 'ما في بطولة حالياً.');

  if (t.started) return send(msg.chat.id, '🔒 البطولة بدأت، ما ممكن تنضم لفريق الآن.');

  const name = (match[1] || '').trim();
  if (!name) return send(msg.chat.id, 'اكتب اسم الفريق.\nمثال: /jointeam الصقور');

  if (playerTeam(t, msg.from.id)) {
    return send(msg.chat.id, 'إنت موجود في فريق بالفعل.');
  }

  const team = findTeam(t, name);
  if (!team) return send(msg.chat.id, 'ما لقيت الفريق ده. تأكد من الاسم.');

  if (team.players.length >= 6) return send(msg.chat.id, 'الفريق اكتمل، ما في أماكن إضافية.');

  const role = team.players.length < 5 ? 'starter' : 'substitute';

  team.players.push({
    id: msg.from.id,
    name: getPlayerName(msg.from),
    role
  });

  team.confirmed = false;

  send(msg.chat.id,
    `✅ انضممت لفريق ${team.name}!\n` +
    `🎮 دورك: ${role === 'starter' ? 'لاعب أساسي' : 'احتياطي'}\n` +
    `👥 العدد الحالي: ${team.players.length}/6`
  );
});

// =========================
// مغادرة الفريق
// =========================
bot.onText(/^\/leave(?:@\w+)?$/, (msg) => {
  const t = getTournament(msg.chat.id);
  if (!t) return send(msg.chat.id, 'ما في بطولة حالياً.');

  if (t.started) return send(msg.chat.id, 'ما ممكن تغادر بعد بداية البطولة.');

  const team = playerTeam(t, msg.from.id);
  if (!team) return send(msg.chat.id, 'إنت ما مسجل في أي فريق.');

  team.players = team.players.filter((player) => player.id !== msg.from.id);

  if (team.players.length === 0) {
    t.teams = t.teams.filter((item) => item.id !== team.id);
    return send(msg.chat.id, `تم حذف فريق ${team.name} لأنه أصبح بدون لاعبين.`);
  }

  if (team.captainId === msg.from.id) {
    team.captainId = team.players[0].id;
  }

  team.players.forEach((player, index) => {
    player.role = index < 5 ? 'starter' : 'substitute';
  });

  team.confirmed = false;

  send(msg.chat.id,
    `👋 غادرت فريق ${team.name}.\n` +
    `👑 القائد الحالي: ${team.players.find((p) => p.id === team.captainId).name}`
  );
});

// =========================
// عرض الفرق واللاعبين
// =========================
bot.onText(/^\/teams(?:@\w+)?$/, (msg) => {
  const t = getTournament(msg.chat.id);
  if (!t) return send(msg.chat.id, 'ما في بطولة حالياً.');

  if (!t.teams.length) return send(msg.chat.id, 'لسه ما في فرق مسجلة.');

  const lines = t.teams.map((team, index) =>
    `${index + 1}. ${team.name}\n` +
    `👥 ${team.players.length}/6\n` +
    `👑 القائد: ${team.players.find((p) => p.id === team.captainId)?.name || 'غير معروف'}\n` +
    `${team.confirmed ? '✅ مؤكد' : '⏳ غير مؤكد'}`
  );

  send(msg.chat.id, `🏆 فرق البطولة:\n\n${lines.join('\n\n')}`);
});

bot.onText(/^\/players(?:@\w+)?$/, (msg) => {
  const t = getTournament(msg.chat.id);
  if (!t) return send(msg.chat.id, 'ما في بطولة حالياً.');

  if (!t.teams.length) return send(msg.chat.id, 'ما في لاعبين مسجلين لحدي الآن.');

  const lines = [];

  for (const team of t.teams) {
    lines.push(`🏆 ${team.name}`);
    for (const player of team.players) {
      const role = player.role === 'substitute' ? 'احتياطي' : 'أساسي';
      lines.push(`• ${player.name} — ${role}`);
    }
    lines.push('');
  }

  send(msg.chat.id, `👥 لاعبو البطولة:\n\n${lines.join('\n')}`);
});

// =========================
// تأكيد الفريق وعرض التشكيلة
// =========================
bot.onText(/^\/confirm(?:@\w+)?$/, (msg) => {
  const t = getTournament(msg.chat.id);
  if (!t) return send(msg.chat.id, 'ما في بطولة حالياً.');
  if (t.started) return send(msg.chat.id, 'البطولة بدأت بالفعل.');

  const team = playerTeam(t, msg.from.id);
  if (!team) return send(msg.chat.id, 'إنت ما عندك فريق.');

  if (!isTeamCaptain(team, msg.from.id)) {
    return send(msg.chat.id, 'القائد فقط يقدر يؤكد الفريق.');
  }

  if (team.players.length !== 6) {
    return send(msg.chat.id, `الفريق محتاج 6 لاعبين. عندكم حالياً ${team.players.length}.`);
  }

  team.confirmed = true;
  send(msg.chat.id, `✅ تم تأكيد فريق ${team.name} للمشاركة في البطولة!`);
});

bot.onText(/^\/roster(?:@\w+)?$/, (msg) => {
  const t = getTournament(msg.chat.id);
  if (!t) return send(msg.chat.id, 'ما في بطولة حالياً.');

  const team = playerTeam(t, msg.from.id);
  if (!team) return send(msg.chat.id, 'إنت ما مسجل في فريق.');

  const players = team.players.map((p, i) =>
    `${i + 1}. ${p.name} — ${p.role === 'substitute' ? 'احتياطي' : 'أساسي'}`
  );

  send(msg.chat.id,
    `🏆 فريقك: ${team.name}\n` +
    `👑 القائد: ${team.players.find((p) => p.id === team.captainId)?.name || 'غير معروف'}\n\n` +
    players.join('\n') +
    `\n\n${team.confirmed ? '✅ الفريق مؤكد' : '⏳ الفريق غير مؤكد'}`
  );
});

// =========================
// تغيير قائد الفريق
// =========================
bot.onText(/^\/captain(?:@\w+)?(?:\s+(\d+))?$/, (msg, match) => {
  const t = getTournament(msg.chat.id);
  if (!t) return send(msg.chat.id, 'ما في بطولة حالياً.');
  if (t.started) return send(msg.chat.id, 'ما ممكن تغيير القائد بعد بداية البطولة.');

  const team = playerTeam(t, msg.from.id);
  if (!team) return send(msg.chat.id, 'إنت ما عندك فريق.');

  if (!isTeamCaptain(team, msg.from.id)) {
    return send(msg.chat.id, 'القائد الحالي فقط يقدر يغير القائد.');
  }

  const newId = Number(match[1]);
  if (!newId) return send(msg.chat.id, 'اكتب رقم اللاعب الجديد.\nمثال: /captain 123456789');

  const player = team.players.find((p) => p.id === newId);
  if (!player) return send(msg.chat.id, 'اللاعب ده ما موجود في فريقك.');

  team.captainId = newId;
  team.confirmed = false;

  send(msg.chat.id, `👑 تم تغيير قائد فريق ${team.name} إلى ${player.name}. على الفريق تأكيد المشاركة من جديد.`);
});

// =========================
// تبديل الأساسي والاحتياطي
// =========================
bot.onText(/^\/substitute(?:@\w+)?(?:\s+(\d+))?$/, (msg, match) => {
  const t = getTournament(msg.chat.id);
  if (!t) return send(msg.chat.id, 'ما في بطولة حالياً.');
  if (t.started) return send(msg.chat.id, 'ما ممكن تبديل اللاعبين بعد بداية البطولة.');

  const team = playerTeam(t, msg.from.id);
  if (!team) return send(msg.chat.id, 'إنت ما عندك فريق.');

  if (!isTeamCaptain(team, msg.from.id)) {
    return send(msg.chat.id, 'القائد فقط يقدر يعمل التبديل.');
  }

  const playerId = Number(match[1]);
  if (!playerId) return send(msg.chat.id, 'اكتب ID اللاعب الاحتياطي.\nمثال: /substitute 123456789');

  const substitute = team.players.find((p) => p.id === playerId);
  if (!substitute || substitute.role !== 'substitute') {
    return send(msg.chat.id, 'اللاعب ده ما احتياطي في فريقك.');
  }

  const starter = team.players.find((p) => p.role === 'starter');
  if (!starter) return send(msg.chat.id, 'ما لقيت لاعباً أساسياً للتبديل.');

  starter.role = 'substitute';
  substitute.role = 'starter';
  team.confirmed = false;

  send(msg.chat.id,
    `🔄 تم التبديل في فريق ${team.name}:\n` +
    `${substitute.name} أصبح أساسياً.\n` +
    `${starter.name} أصبح احتياطياً.\n` +
    'أكد الفريق من جديد بالأمر /confirm.'
  );
});

// =========================
// قوانين البطولة
// =========================
bot.onText(/^\/rules(?:@\w+)?$/, (msg) => {
  const t = getTournament(msg.chat.id);
  if (!t) return send(msg.chat.id, 'ما في بطولة حالياً.');
  send(msg.chat.id, `📜 قوانين ${t.name}:\n\n${t.rules}`);
});// =========================
// عرض المباريات
// =========================
bot.onText(/^\/matches(?:@\w+)?$/, (msg) => {
  const t = getTournament(msg.chat.id);
  if (!t) return send(msg.chat.id, 'ما في بطولة حالياً.');

  if (!t.started) return send(msg.chat.id, 'البطولة لسه ما بدأت.');

  const lines = [];

  t.rounds.forEach((round, roundIndex) => {
    lines.push(`\n🏆 الجولة ${roundIndex + 1}`);

    round.forEach((match) => {
      lines.push(formatMatch(t, match, roundIndex));
    });
  });

  const champion = getChampion(t);
  if (champion) {
    t.champion = champion;
    lines.push(`\n👑 بطل البطولة: ${teamName(t, champion)}`);
  }

  send(msg.chat.id, lines.join('\n\n'));
});

// =========================
// بدء البطولة
// =========================
bot.onText(/^\/start_tournament(?:@\w+)?$/, (msg) => {
  const t = getTournament(msg.chat.id);
  if (!t) return send(msg.chat.id, 'ما في بطولة لإنطلاقها.');

  if (!isTournamentAdmin(msg, t)) {
    return send(msg.chat.id, '⛔ الأمر ده للمنظمين فقط.');
  }

  if (t.started) return send(msg.chat.id, 'البطولة بدأت بالفعل.');

  if (t.teams.length < 2) {
    return send(msg.chat.id, 'محتاجين فريقين على الأقل لبدء البطولة.');
  }

  const incomplete = t.teams.filter((team) =>
    team.players.length !== 6 || !team.confirmed
  );

  if (incomplete.length) {
    return send(msg.chat.id,
      '⚠️ الفرق التالية لم تكمل التسجيل أو لم تؤكد المشاركة:\n' +
      incomplete.map((team) => `• ${team.name} (${team.players.length}/6)`).join('\n')
    );
  }

  t.rounds = createBracket(t.teams);
  t.started = true;
  t.champion = null;

  const firstRound = t.rounds[0];
  const matches = firstRound.map((match) => formatMatch(t, match, 0));

  const champion = getChampion(t);
  if (champion) t.champion = champion;

  send(msg.chat.id,
    `🚀 بدأت بطولة ${t.name}!\n` +
    '🏆 النظام: خروج المغلوب\n\n' +
    matches.join('\n\n') +
    (champion ? `\n\n👑 بطل البطولة: ${teamName(t, champion)}` : '') +
    '\n\nلمعرفة بقية الجدول استخدم /matches'
  );
});

// =========================
// اقتراح نتيجة مباراة
// /result رقم_المباراة 1 أو 2
// =========================
bot.onText(/^\/result(?:@\w+)?(?:\s+(\d+)\s+([12]))?$/, (msg, match) => {
  const t = getTournament(msg.chat.id);
  if (!t) return send(msg.chat.id, 'ما في بطولة حالياً.');

  if (!isTournamentAdmin(msg, t)) {
    return send(msg.chat.id, '⛔ اعتماد النتائج للمنظمين فقط.');
  }

  if (!t.started) return send(msg.chat.id, 'البطولة لم تبدأ بعد.');

  const matchNumber = Number(match[1]);
  const choice = Number(match[2]);

  if (!matchNumber || !choice) {
    return send(msg.chat.id,
      'طريقة الاستخدام:\n/result رقم_المباراة 1 أو 2\n\n' +
      'استخدم /matches لمعرفة أرقام المباريات.'
    );
  }

  const found = findMatchByNumber(t, matchNumber);
  if (!found) return send(msg.chat.id, 'ما لقيت المباراة بالرقم ده.');

  const game = found.match;

  if (game.status !== 'pending') {
    return send(msg.chat.id, 'المباراة دي ما متاحة لاستقبال نتيجة جديدة.');
  }

  if (!game.a || !game.b) {
    return send(msg.chat.id, 'المباراة لسه ما اكتملت أطرافها.');
  }

  const winnerId = choice === 1 ? game.a : game.b;
  const loserId = choice === 1 ? game.b : game.a;

  game.status = 'awaiting_approval';
  game.pendingResult = {
    winnerId,
    loserId,
    proposedBy: msg.from.id,
    proposedAt: Date.now()
  };

  const keyboard = {
    inline_keyboard: [[
      {
        text: '✅ اعتماد النتيجة',
        callback_data: `approve_result:${game.id}`
      },
      {
        text: '❌ رفض النتيجة',
        callback_data: `reject_result:${game.id}`
      }
    ]]
  };

  send(msg.chat.id,
    `📋 نتيجة مقترحة للمباراة #${game.number}\n\n` +
    `🏆 الفائز المقترح: ${teamName(t, winnerId)}\n` +
    `❌ الخاسر المقترح: ${teamName(t, loserId)}\n\n` +
    'هل تعتمد النتيجة؟',
    { reply_markup: keyboard }
  );
});

// =========================
// اعتماد أو رفض النتيجة
// =========================
bot.on('callback_query', async (query) => {
  const data = query.data || '';
  if (!data.startsWith('approve_result:') &&
      !data.startsWith('reject_result:')) {
    return;
  }

  const message = query.message;
  if (!message || !message.chat) {
    return bot.answerCallbackQuery(query.id, {
      text: 'ما قدرت أحدد المحادثة.'
    }).catch(() => {});
  }

  const chatId = message.chat.id;
  const t = getTournament(chatId);

  if (!t) {
    return bot.answerCallbackQuery(query.id, {
      text: 'البطولة غير موجودة.'
    }).catch(() => {});
  }

  const userIsAdmin =
    query.from.id === OWNER_ID ||
    query.from.id === t.owner ||
    organizers.has(query.from.id);

  if (!userIsAdmin) {
    return bot.answerCallbackQuery(query.id, {
      text: 'الاعتماد للمالك والمنظمين فقط.'
    }).catch(() => {});
  }

  const [action, matchId] = data.split(':');
  const game = t.rounds.flat().find((item) => item.id === matchId);

  if (!game || game.status !== 'awaiting_approval' || !game.pendingResult) {
    return bot.answerCallbackQuery(query.id, {
      text: 'النتيجة دي اتعالجت أو لم تعد متاحة.'
    }).catch(() => {});
  }

  if (action === 'reject_result') {
    game.status = 'pending';
    game.pendingResult = null;

    await bot.answerCallbackQuery(query.id, {
      text: 'تم رفض النتيجة.'
    }).catch(() => {});

    await bot.editMessageText(
      `❌ تم رفض نتيجة المباراة #${game.number}.\nيمكن للمنظم إرسال النتيجة الصحيحة من جديد.`,
      {
        chat_id: chatId,
        message_id: message.message_id
      }
    ).catch(() => {});

    return;
  }

  game.winner = game.pendingResult.winnerId;
  game.status = 'done';
  game.pendingResult = null;

  propagateRounds(t.rounds);

  const champion = getChampion(t);
  if (champion) t.champion = champion;

  await bot.answerCallbackQuery(query.id, {
    text: 'تم اعتماد النتيجة بنجاح!'
  }).catch(() => {});

  await bot.editMessageText(
    `✅ تم اعتماد نتيجة المباراة #${game.number}\n\n` +
    `🏆 الفائز: ${teamName(t, game.winner)}\n` +
    (champion ? `\n👑 بطل البطولة: ${teamName(t, champion)}` : ''),
    {
      chat_id: chatId,
      message_id: message.message_id
    }
  ).catch(() => {});

  if (!champion) {
    await send(chatId, '📢 تم تحديث الجدول. استخدم /matches لمشاهدة المباريات القادمة.');
  } else {
    await send(chatId, `🎉 مبروك! فريق ${teamName(t, champion)} فاز بالبطولة! 👑`);
  }
});

// =========================
// عرض القوانين وتعديلها
// =========================
bot.onText(/^\/setrules(?:@\w+)?(?:\s+([\s\S]+))?$/, (msg, match) => {
  const t = getTournament(msg.chat.id);
  if (!t) return send(msg.chat.id, 'ما في بطولة حالياً.');

  if (!isTournamentAdmin(msg, t)) {
    return send(msg.chat.id, 'الأمر ده للمنظمين فقط.');
  }

  const rules = (match[1] || '').trim();
  if (!rules) return send(msg.chat.id, 'اكتب القوانين بعد الأمر.');

  t.rules = rules;
  send(msg.chat.id, '✅ تم تحديث قوانين البطولة.');
});// Resolve a dispute
bot.onText(/\/resolve(?:@\w+)?\s+(\d+)\s+(accept|reject)/i, (msg, match) => {
  const t = getTournament(msg.chat.id);

  if (!t || !isTournamentAdmin(msg, t)) {
    return bot.sendMessage(msg.chat.id, 'الأمر ده للمنظمين بس يا زول 😂');
  }

  const disputeId = match[1]; // تم التصحيح: نخليه نصاً وليس رقماً
  const decision = match[2].toLowerCase();

  const dispute = (t.disputes || []).find(
    (item) => item.id === disputeId
  );

  if (!dispute) {
    return bot.sendMessage(msg.chat.id, 'ما لقيت الاعتراض ده.');
  }

  if (dispute.status !== 'open') {
    return bot.sendMessage(msg.chat.id, 'الاعتراض ده اتعالج قبل كده.');
  }

  dispute.status = decision === 'accept' ? 'accepted' : 'rejected';

  bot.sendMessage(
    msg.chat.id,
    decision === 'accept'
      ? 'تم قبول الاعتراض ✅'
      : 'تم رفض الاعتراض ❌'
  );
});
