const TelegramBot = require('node-telegram-bot-api');

const TOKEN = process.env.BOT_TOKEN;
const OWNER_ID = 8988818322;

if (!TOKEN) throw new Error('BOT_TOKEN is missing');

const bot = new TelegramBot(TOKEN, { polling: true });
const tournaments = {};

function getTournament(chatId) {
    return tournaments[chatId];
}

function isOwner(t, userId) {
    return !!t && t.owner === userId;
}

function findTeam(t, name) {
    return t.teams.find(
        x => x.name.toLowerCase() === name.trim().toLowerCase()
    );
}

function playerTeam(t, userId) {
    return t.teams.find(
        x => x.players.some(p => p.id === userId)
    );
}

function teamName(t, id) {
    const team = t.teams.find(x => x.id === id);
    return team ? team.name : 'فريق غير معروف';
}

function createSchedule(teams) {
    let list = [...teams];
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
        'جاهزة أنظم ليكم المنافسة، لكن اللعب عليكم إنتو 😂\n\n' +
        'اكتبي /menu عشان تشوفي أوامري.'
    );
});

// قائمة الأوامر
bot.onText(/^\/menu$/, msg => {
    bot.sendMessage(
        msg.chat.id,
        '🏆 قائمة أوامر بلانا:\n\n' +
        'إنشاء بطولة:\n/tour اسم البطولة\n\n' +
        'إنشاء فريق:\n/team اسم الفريق\n\n' +
        'الانضمام لفريق:\n/join اسم الفريق\n\n' +
        'مغادرة الفريق:\n/leave\n\n' +
        'عرض الفرق:\n/teams\n' +
        'عرض اللاعبين:\n/players\n\n' +
        'إنشاء جدول الدوري:\n/schedule\n' +
        'عرض المباريات:\n/matches\n' +
        'تسجيل نتيجة:\n/result رقم_المباراة أهداف_الفريق_الأول أهداف_الفريق_الثاني\n' +
        'جدول النقاط:\n/table\n' +
        'تصفير البطولة:\n/reset\n\n' +
        'الفريق يتكون من 5 لاعبين.\n' +
        'الفوز 3 نقاط، التعادل نقطة، والخسارة صفر ❤️'
    );
});

// إنشاء بطولة - لصاحب البوت فقط
bot.onText(/^\/tour(?:\s+(.+))?$/, (msg, match) => {
    const chatId = msg.chat.id;

    if (msg.from.id !== OWNER_ID) {
        return bot.sendMessage(chatId, 'يا زول الأمر ده خاص بصاحبة بلانا قصدي صاحب بلانا 😂');
    }

    const name = match[1] || 'بطولة بلانا';

    tournaments[chatId] = {
        name,
        owner: msg.from.id,
        teams: [],
        matches: [],
        started: false
    };

    bot.sendMessage(
        chatId,
        `🔥 يا سلام! أنشأت ${name}\n\n` +
        'كل فريق لازم يكون من 5 لاعبين.\n' +
        'ابدأوا بإنشاء الفرق بالأمر:\n' +
        '/team اسم الفريق'
    );
});

// إنشاء فريق
bot.onText(/^\/team(?:\s+(.+))?$/, (msg, match) => {
    const chatId = msg.chat.id;
    const t = getTournament(chatId);

    if (!t) {
        return bot.sendMessage(chatId, 'ما في بطولة شغالة هسي. خلي صاحب البطولة يبدأ 😂');
    }

    if (t.started) {
        return bot.sendMessage(chatId, 'التسجيل قفل يا أبطال، الجدول اتعمل!');
    }

    const name = match[1];

    if (!name) {
        return bot.sendMessage(chatId, 'اكتبي اسم الفريق بعد /team يا كابتن.');
    }

    if (playerTeam(t, msg.from.id)) {
        return bot.sendMessage(chatId, 'إنت مسجل في فريق بالفعل، ما حتلعبي بفريقين 😂');
    }

    if (findTeam(t, name)) {
        return bot.sendMessage(chatId, 'اسم الفريق ده موجود، اختاروا اسم تاني.');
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
        `🎉 مبروك إنشاء فريق ${team.name}!\n` +
        'إنت بقيت القائد وأول لاعب.\n' +
        'باقي ليك 4 لاعبين.\n\n' +
        '📸 أرسل صورة فريقكم هنا عشان أعتمدها شعار رسمي.'
    );
});

// الانضمام لفريق
bot.onText(/^\/join(?:\s+(.+))?$/, (msg, match) => {
    const chatId = msg.chat.id;
    const t = getTournament(chatId);

    if (!t) return bot.sendMessage(chatId, 'ما في بطولة حالياً يا بطل.');

    if (t.started) {
        return bot.sendMessage(chatId, 'التسجيل انتهى، فاتك القطار 😂');
    }

    const name = match[1];

    if (!name) {
        return bot.sendMessage(chatId, 'اكتب اسم الفريق: /join اسم الفريق');
    }

    if (playerTeam(t, msg.from.id)) {
        return bot.sendMessage(chatId, 'إنت مسجل في فريق بالفعل.');
    }

    const team = findTeam(t, name);

    if (!team) {
        return bot.sendMessage(chatId, 'ما لقيت الفريق ده. شوفي /teams.');
    }

    if (team.players.length >= 5) {
        return bot.sendMessage(chatId, 'الفريق اكتمل بخمسة لاعبين، ما في كرسي زيادة 😂');
    }

    team.players.push({
        id: msg.from.id,
        name: msg.from.first_name || 'لاعب'
    });

    bot.sendMessage(
        chatId,
        `❤️ يا سلام! انضممت لفريق ${team.name}.\n` +
        `العدد الحالي: ${team.players.length}/5`
    );
});

// مغادرة الفريق
bot.onText(/^\/leave$/, msg => {
    const chatId = msg.chat.id;
    const t = getTournament(chatId);

    if (!t) return bot.sendMessage(chatId, 'ما في بطولة حالياً.');

    if (t.started) {
        return bot.sendMessage(chatId, 'ما ممكن تغير فريقك بعد بداية الدوري.');
    }

    const team = playerTeam(t, msg.from.id);

    if (!team) {
        return bot.sendMessage(chatId, 'إنت ما مسجل في أي فريق.');
    }

    team.players = team.players.filter(p => p.id !== msg.from.id);

    if (team.players.length === 0) {
        t.teams = t.teams.filter(x => x.id !== team.id);
        bot.sendMessage(chatId, `تم حذف فريق ${team.name} لأنه بقى بدون لاعبين.`);
        return;
    }

    if (team.captain === msg.from.id) {
        team.captain = team.players[0].id;
    }

    bot.sendMessage(chatId, `تم خروجك من فريق ${team.name}.`);
});

// استقبال صورة الفريق
bot.on('photo', msg => {
    const chatId = msg.chat.id;
    const t = getTournament(chatId);

    if (!t) return;

    const team = t.teams.find(
        x => x.captain === msg.from.id && x.waitingForPhoto
    );

    if (!team) return;

    const photos = msg.photo;
    team.photo = photos[photos.length - 1].file_id;
    team.waitingForPhoto = false;

    bot.sendMessage(
        chatId,
        `😍 يا سلام! اعتمدت صورة فريق ${team.name}!\n` +
        'بقى عندكم شعار رسمي، النجومية قربت 😂❤️'
    );
});

// عرض الفرق وصورها
bot.onText(/^\/teams$/, async msg => {
    const chatId = msg.chat.id;
    const t = getTournament(chatId);

    if (!t || t.teams.length === 0) {
        return bot.sendMessage(chatId, 'لسه ما في فرق مسجلة.');
    }

    for (const team of t.teams) {
        const caption =
            `⚽ ${team.name}\n` +
            `👥 اللاعبين: ${team.players.length}/5\n` +
            `👑 القائد: ${team.players.find(p => p.id === team.captain)?.name || 'غير معروف'}`;

        try {
            if (team.photo) {
                await bot.sendPhoto(chatId, team.photo, {
                    caption
                });
            } else {
                await bot.sendMessage(chatId, caption + '\n📸 الصورة لسه ما وصلت.');
            }
        } catch (error) {
            await bot.sendMessage(chatId, caption);
        }
    }
});

// عرض اللاعبين
bot.onText(/^\/players$/, msg => {
    const t = getTournament(msg.chat.id);

    if (!t || t.teams.length === 0) {
        return bot.sendMessage(msg.chat.id, 'ما في لاعبين مسجلين لسه.');
    }

    const text = t.teams.map(team =>
        `⚽ ${team.name} (${team.players.length}/5)\n` +
        team.players.map((p, i) => `${i + 1}. ${p.name}`).join('\n')
    ).join('\n\n');

    bot.sendMessage(msg.chat.id, `👥 لاعبين البطولة\n\n${text}`);
});

// إنشاء جدول الدوري
bot.onText(/^\/schedule$/, msg => {
    const chatId = msg.chat.id;
    const t = getTournament(chatId);

    if (!isOwner(t, msg.from.id)) {
        return bot.sendMessage(chatId, 'إنشاء الجدول من اختصاص صاحب البطولة 😎');
    }

    if (t.started) {
        return bot.sendMessage(chatId, 'الجدول اتعمل خلاص.');
    }

    if (t.teams.length < 2) {
        return bot.sendMessage(chatId, 'لازم فريقين على الأقل.');
    }

    const incomplete = t.teams.filter(team => team.players.length !== 5);

    if (incomplete.length) {
        const list = incomplete.map(
            team => `${team.name}: ${team.players.length}/5`
        ).join('\n');

        return bot.sendMessage(
            chatId,
            'الفرق دي لسه ناقصة لاعبين:\n\n' + list
        );
    }

    t.matches = createSchedule(t.teams);
    t.started = true;

    bot.sendMessage(
        chatId,
        `🔥 بدأ الدوري يا أبطال!\n` +
        `عدد الفرق: ${t.teams.length}\n` +
        `عدد المباريات: ${t.matches.length}\n\n` +
        'اكتبوا /matches لمشاهدة الجدول.'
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
            : 'الحالة: لم تلعب بعد')
    ).join('\n\n');

    bot.sendMessage(msg.chat.id, `📅 جدول المباريات\n\n${text}`);
});

// تسجيل نتيجة مباراة
bot.onText(/^\/result\s+(\d+)\s+(\d+)\s+(\d+)$/, (msg, match) => {
    const chatId = msg.chat.id;
    const t = getTournament(chatId);

    if (!isOwner(t, msg.from.id)) {
        return bot.sendMessage(chatId, 'تسجيل النتائج لصاحب البطولة بس.');
    }

    if (!t.started) {
        return bot.sendMessage(chatId, 'اعملوا الجدول أولاً.');
    }

    const number = Number(match[1]);
    const score1 = Number(match[2]);
    const score2 = Number(match[3]);

    const game = t.matches.find(m => m.number === number);

    if (!game) {
        return bot.sendMessage(chatId, 'رقم المباراة غير موجود.');
    }

    game.homeScore = score1;
    game.awayScore = score2;
    game.played = true;

    bot.sendMessage(
        chatId,
        `✅ سجلت النتيجة!\n` +
        `${teamName(t, game.home)} ${score1} - ${score2} ${teamName(t, game.away)}\n\n` +
        'شوفي /table عشان الترتيب.'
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
    const chatId = msg.chat.id;
    const t = getTournament(chatId);

    if (!isOwner(t, msg.from.id)) {
        return bot.sendMessage(chatId, 'التصفير لصاحب البطولة فقط.');
    }

    delete tournaments[chatId];

    bot.sendMessage(
        chatId,
        '♻️ صفّرت البطولة يا أبطال!\nمستعدة لبطولة جديدة متى ما دايرين ❤️'
    );
});

// ردود بلانا السودانية
const replies = [
    'يا زول إنت داخل تلعب ولا جاي تتفرج؟ 😂',
    'يا سلام عليكم، الهمة دي عاجباني شديد ❤️',
    'بالراحة يا جماعة، أنا متابعة كل حاجة 😂',
    'الليلة شكلها منافسة نار 🔥',
    'ياخ ورونا اللعب التقيل!',
    'أها يا أبطال، ما دايرة أشوف نوم في الملعب 😎',
    'الخسران يعزم الشاي بعد المباراة ☕😂',
    'أنا مبسوطة بالحماس ده شديد ❤️',
    'يا جماعة اللعب النظيف، ما دايرة مشاكل في فريقي 😂',
    'أها يا كابتن، ورينا شطارتك!'
];

bot.on('message', msg => {
    if (!msg.text || msg.text.startsWith('/')) return;
    if (msg.photo) return;

    if (Math.random() < 0.20) {
        const reply = replies[Math.floor(Math.random() * replies.length)];
        bot.sendMessage(msg.chat.id, reply);
    }
});

console.log('Blana Tournament Manager is running 🌸');
