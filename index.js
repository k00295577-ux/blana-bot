
const TelegramBot = require('node-telegram-bot-api');

const TOKEN = process.env.BOT_TOKEN;
const OWNER_ID = 8988818322;

if (!TOKEN) throw new Error('BOT_TOKEN is missing');

const bot = new TelegramBot(TOKEN, { polling: true });
const tournaments = {};

function getTournament(chatId) {
    return tournaments[chatId] || null;
}

function isOwner(t, userId) {
    return !!t && t.owner === userId;
}

function findTeam(t, name) {
    return t.teams.find(
        team => team.name.toLowerCase() === name.trim().toLowerCase()
    );
}

function playerTeam(t, userId) {
    return t.teams.find(team =>
        team.players.some(player => player.id === userId)
    );
}

function teamName(t, id) {
    const team = t.teams.find(x => x.id === id);
    return team ? team.name : 'فريق غير معروف';
}

function createSchedule(teams) {
    const list = [...teams];
    if (list.length % 2) list.push(null);

    const matches = [];
    const rounds = list.length - 1;
    const half = list.length / 2;
    let number = 1;

    for (let r = 0; r < rounds; r++) {
        for (let i = 0; i < half; i++) {
            const a = list[i];
            const b = list[list.length - 1 - i];

            if (a && b) {
                matches.push({
                    number: number++,
                    home: a.id,
                    away: b.id,
                    homeScore: null,
                    awayScore: null,
                    played: false
                });
            }
        }

        const last = list.pop();
        list.splice(1, 0, last);
    }

    return matches;
}

function standings(t) {
    const rows = t.teams.map(team => ({
        id: team.id,
        name: team.name,
        played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        gf: 0,
        ga: 0,
        points: 0
    }));

    for (const m of t.matches) {
        if (!m.played) continue;

        const a = rows.find(x => x.id === m.home);
        const b = rows.find(x => x.id === m.away);
        if (!a || !b) continue;

        a.played++;
        b.played++;
        a.gf += m.homeScore;
        a.ga += m.awayScore;
        b.gf += m.awayScore;
        b.ga += m.homeScore;

        if (m.homeScore > m.awayScore) {
            a.wins++;
            b.losses++;
            a.points += 3;
        } else if (m.homeScore < m.awayScore) {
            b.wins++;
            a.losses++;
            b.points += 3;
        } else {
            a.draws++;
            b.draws++;
            a.points++;
            b.points++;
        }
    }

    return rows.sort((a, b) =>
        b.points - a.points ||
        (b.gf - b.ga) - (a.gf - a.ga) ||
        b.gf - a.gf
    );
}

// البداية
bot.onText(/^\/start$/, msg => {
    bot.sendMessage(
        msg.chat.id,
        'يا هلا والله بيك ❤️🌸\n' +
        'أنا بلانا، صاحبتك الرقمية ومديرة البطولات.\n' +
        'أنا جاهزة أنظم ليكم المنافسة 😂\n\n' +
        'اكتبي /menu عشان تشوفي أوامري.'
    );
});

// قائمة الأوامر
bot.onText(/^\/menu$/, msg => {
    bot.sendMessage(
        msg.chat.id,
        '🏆 قائمة أوامر بلانا:\n\n' +
        '/tour اسم البطولة - إنشاء بطولة\n' +
        '/team اسم الفريق - إنشاء فريق\n' +
        '/join اسم الفريق - الانضمام لفريق\n' +
        '/leave - مغادرة الفريق\n' +
        '/teams - عرض الفرق\n' +
        '/players - عرض اللاعبين\n' +
        '/schedule - إنشاء جدول الدوري\n' +
        '/matches - عرض المباريات\n' +
        '/result رقم المباراة أهداف1 أهداف2 - تسجيل نتيجة\n' +
        '/table - ترتيب الفرق\n' +
        '/reset - تصفير البطولة\n\n' +
        'كل فريق 5 لاعبين ❤️'
    );
});

// إنشاء بطولة
bot.onText(/^\/tour(?:\s+(.+))?$/, (msg, match) => {
    if (msg.from.id !== OWNER_ID) {
        return bot.sendMessage(msg.chat.id, 'الأمر ده خاص بصاحب بلانا 😂');
    }

    const name = match[1] || 'بطولة بلانا';

    tournaments[msg.chat.id] = {
        name,
        owner: msg.from.id,
        teams: [],
        matches: [],
        started: false
    };

    bot.sendMessage(
        msg.chat.id,
        `🔥 تم إنشاء ${name}!\nابدأوا بإنشاء الفرق بالأمر:\n/team اسم الفريق`
    );
});

// إنشاء فريق
bot.onText(/^\/team(?:\s+(.+))?$/, (msg, match) => {
    const chatId = msg.chat.id;
    const t = getTournament(chatId);
    const name = match[1];

    if (!t) return bot.sendMessage(chatId, 'ما في بطولة. خلي صاحب بلانا يكتب /tour 😂');
    if (t.started) return bot.sendMessage(chatId, 'التسجيل قفل!');
    if (!name) return bot.sendMessage(chatId, 'اكتب اسم الفريق بعد /team');
    if (playerTeam(t, msg.from.id)) {
        return bot.sendMessage(chatId, 'إنت مسجل في فريق بالفعل 😂');
    }
    if (findTeam(t, name)) {
        return bot.sendMessage(chatId, 'اسم الفريق ده موجود.');
    }

    const team = {
        id: Date.now() + Math.floor(Math.random() * 1000),
        name: name.trim(),
        captain: msg.from.id,
        photo: null,
        waitingForPhoto: true,
        players: [{
            id: msg.from.id,
            name: msg.from.first_name || 'قائد الفريق'
        }]
    };

    t.teams.push(team);

    bot.sendMessage(
        chatId,
        `🎉 تم إنشاء فريق ${team.name}!\nإنت القائد وأول لاعب.\nباقي 4 لاعبين.\n\nأرسل صورة الفريق هنا عشان أعتمدها شعار رسمي 📸`
    );
});

// الانضمام لفريق
bot.onText(/^\/join(?:\s+(.+))?$/, (msg, match) => {
    const chatId = msg.chat.id;
    const t = getTournament(chatId);
    const name = match[1];

    if (!t) return bot.sendMessage(chatId, 'ما في بطولة حالياً.');
    if (t.started) return bot.sendMessage(chatId, 'التسجيل انتهى 😂');
    if (!name) return bot.sendMessage(chatId, 'اكتب /join اسم الفريق');
    if (playerTeam(t, msg.from.id)) {
        return bot.sendMessage(chatId, 'إنت مسجل في فريق بالفعل.');
    }

    const team = findTeam(t, name);
    if (!team) return bot.sendMessage(chatId, 'ما لقيت الفريق ده. استخدم /teams');
    if (team.players.length >= 5) {
        return bot.sendMessage(chatId, 'الفريق اكتمل بخمسة لاعبين 😂');
    }

    team.players.push({
        id: msg.from.id,
        name: msg.from.first_name || 'لاعب'
    });

    bot.sendMessage(
        chatId,
        `❤️ انضممت لفريق ${team.name}!\nالعدد الحالي: ${team.players.length}/5`
    );
});

// مغادرة الفريق
bot.onText(/^\/leave$/, msg => {
    const chatId = msg.chat.id;
    const t = getTournament(chatId);

    if (!t) return bot.sendMessage(chatId, 'ما في بطولة حالياً.');
    if (t.started) return bot.sendMessage(chatId, 'ما ممكن تغير فريقك بعد بداية الدوري.');

    const team = playerTeam(t, msg.from.id);
    if (!team) return bot.sendMessage(chatId, 'إنت ما مسجل في أي فريق.');

    team.players = team.players.filter(p => p.id !== msg.from.id);

    if (team.players.length === 0) {
        t.teams = t.teams.filter(x => x.id !== team.id);
    } else if (team.captain === msg.from.id) {
        team.captain = team.players[0].id;
    }

    bot.sendMessage(chatId, `تم خروجك من فريق ${team.name}.`);
});

// استقبال صورة الفريق
bot.on('photo', msg => {
    const t = getTournament(msg.chat.id);
    if (!t) return;

    const team = t.teams.find(
        x => x.captain === msg.from.id && x.waitingForPhoto
    );
    if (!team) return;

    team.photo = msg.photo[msg.photo.length - 1].file_id;
    team.waitingForPhoto = false;

    bot.sendMessage(msg.chat.id, `😍 اعتمدت صورة فريق ${team.name}!`);
});

// عرض الفرق
bot.onText(/^\/teams$/, async msg => {
    const t = getTournament(msg.chat.id);

    if (!t || t.teams.length === 0) {
        return bot.sendMessage(msg.chat.id, 'لسه ما في فرق مسجلة.');
    }

    for (const team of t.teams) {
        const caption =
            `⚽ ${team.name}\n` +
            `👥 اللاعبين: ${team.players.length}/5`;

        if (team.photo) {
            await bot.sendPhoto(msg.chat.id, team.photo, { caption });
        } else {
            await bot.sendMessage(msg.chat.id, caption + '\n📸 الصورة لسه ما وصلت.');
        }
    }
});

// عرض اللاعبين
bot.onText(/^\/players$/, msg => {
    const t = getTournament(msg.chat.id);
    if (!t || t.teams.length === 0) {
        return bot.sendMessage(msg.chat.id, 'ما في لاعبين مسجلين.');
    }

    const text = t.teams.map(team =>
        `⚽ ${team.name} (${team.players.length}/5)\n` +
        team.players.map((p, i) => `${i + 1}. ${p.name}`).join('\n')
    ).join('\n\n');

    bot.sendMessage(msg.chat.id, `👥 لاعبين البطولة\n\n${text}`);
});

// إنشاء جدول الدوري
bot.onText(/^\/schedule$/, msg => {
    const t = getTournament(msg.chat.id);

    if (!isOwner(t, msg.from.id)) {
        return bot.sendMessage(msg.chat.id, 'إنشاء الجدول لصاحب البطولة بس 😎');
    }
    if (t.started) return bot.sendMessage(msg.chat.id, 'الجدول اتعمل خلاص.');
    if (t.teams.length < 2) {
        return bot.sendMessage(msg.chat.id, 'لازم فريقين على الأقل.');
    }

    const incomplete = t.teams.filter(team => team.players.length !== 5);
    if (incomplete.length) {
        const list = incomplete.map(
            team => `${team.name}: ${team.players.length}/5`
        ).join('\n');

        return bot.sendMessage(msg.chat.id, 'الفرق دي لسه ناقصة:\n' + list);
    }

    t.matches = createSchedule(t.teams);
    t.started = true;

    bot.sendMessage(
        msg.chat.id,
        `🔥 بدأ الدوري!\nعدد الفرق: ${t.teams.length}\nعدد المباريات: ${t.matches.length}\nاكتب /matches لمشاهدة الجدول.`
    );
});

// عرض المباريات
bot.onText(/^\/matches$/, msg => {
    const t = getTournament(msg.chat.id);
    if (!t || t.matches.length === 0) {
        return bot.sendMessage(msg.chat.id, 'الجدول لسه ما اتعمل.');
    }

    const text = t.matches.map(m =>
        `${m.number}. ${teamName(t, m.home)} × ${teamName(t, m.away)}\n` +
        (m.played
            ? `النتيجة: ${m.homeScore} - ${m.awayScore}`
            : 'لم تلعب بعد')
    ).join('\n\n');

    bot.sendMessage(msg.chat.id, `📅 جدول المباريات\n\n${text}`);
});

// تسجيل نتيجة
bot.onText(/^\/result\s+(\d+)\s+(\d+)\s+(\d+)$/, (msg, match) => {
    const t = getTournament(msg.chat.id);

    if (!isOwner(t, msg.from.id)) {
        return bot.sendMessage(msg.chat.id, 'تسجيل النتائج لصاحب البطولة بس.');
    }
    if (!t.started) return bot.sendMessage(msg.chat.id, 'اعملوا الجدول أولاً.');

    const number = Number(match[1]);
    const score1 = Number(match[2]);
    const score2 = Number(match[3]);

    const game = t.matches.find(m => m.number === number);
    if (!game) return bot.sendMessage(msg.chat.id, 'رقم المباراة غير موجود.');

    game.homeScore = score1;
    game.awayScore = score2;
    game.played = true;

    bot.sendMessage(
        msg.chat.id,
        `✅ سجلت النتيجة!\n${teamName(t, game.home)} ${score1} - ${score2} ${teamName(t, game.away)}`
    );
});

// جدول النقاط
bot.onText(/^\/table$/, msg => {
    const t = getTournament(msg.chat.id);
    if (!t || t.teams.length === 0) {
        return bot.sendMessage(msg.chat.id, 'ما في بطولة حالياً.');
    }

    const rows = standings(t);
    const text = rows.map((x, i) =>
        `${i + 1}. ${x.name}\n` +
        `لعب: ${x.played} | فوز: ${x.wins} | تعادل: ${x.draws} | خسارة: ${x.losses}\n` +
        `له: ${x.gf} | عليه: ${x.ga} | الفارق: ${x.gf - x.ga}\n` +
        `🏆 النقاط: ${x.points}`
    ).join('\n\n');

    bot.sendMessage(msg.chat.id, `📊 ترتيب ${t.name}\n\n${text}`);
});

// تصفير البطولة
bot.onText(/^\/reset$/, msg => {
    const t = getTournament(msg.chat.id);

    if (!isOwner(t, msg.from.id)) {
        return bot.sendMessage(msg.chat.id, 'التصفير لصاحب البطولة فقط.');
    }

    delete tournaments[msg.chat.id];
    bot.sendMessage(msg.chat.id, '♻️ صفّرت البطولة! جاهزة لبطولة جديدة ❤️');
});

// ردود بلانا
const replies = [
    'يا زول إنت داخل تلعب ولا جاي تتفرج؟ 😂',
    'يا سلام عليكم، الهمة دي عاجباني ❤️',
    'بالراحة يا جماعة، أنا متابعة كل حاجة 😂',
    'الليلة شكلها منافسة نار 🔥',
    'ياخ ورونا اللعب التقيل!',
    'الخسران يعزم الشاي بعد المباراة ☕😂',
    'أنا مبسوطة بالحماس ده شديد ❤️'
];

bot.on('message', msg => {
    if (!msg.text || msg.text.startsWith('/') || msg.photo) return;

    if (Math.random() < 0.20) {
        const reply = replies[Math.floor(Math.random() * replies.length)];
        bot.sendMessage(msg.chat.id, reply);
    }
});

console.log('Blana Tournament Manager is running 🌸');
