const TelegramBot = require('node-telegram-bot-api');

// ضع توكن بوت بلانا هنا
const TOKEN = process.env.BOT_TOKEN;


const bot = new TelegramBot(TOKEN, { polling: true });

const tournaments = {};

function getTournament(chatId) {
    if (!tournaments[chatId]) {
        tournaments[chatId] = {
            name: 'بطولة بلانا',
            owner: null,
            players: [],
            started: false
        };
    }
    return tournaments[chatId];
}

function isOwner(tournament, userId) {
    return tournament.owner === userId;
}

function shuffle(array) {
    const result = [...array];

    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }

    return result;
}

bot.onText(/\/start/, (msg) => {
    bot.sendMessage(
        msg.chat.id,
        'يا هلا والله بيك في بلانا 🌸❤️\nأنا بلانا، جاهزة ننظم ليكم البطولة!'
    );
});

bot.onText(/\/tour(?:\s+(.+))?/, (msg, match) => {
    const chatId = msg.chat.id;
    const userId = msg.from.id;
    if (userId !== 8988818322) {
        return bot.sendMessage(chatId, "الأمر ده خاص بصاحب البوت بس.");
    }

    const tournament = {
        name: match[1] || 'بطولة بلانا',
        owner: userId,
        players: [],
        started: false
    };

    tournaments[chatId] = tournament;

    bot.sendMessage(
        chatId,
        `🔥 تم إنشاء ${tournament.name}!\n\n` +
        'للانضمام اكتب /join\n' +
        'لعرض اللاعبين اكتب /players\n' +
        'صاحب البطولة يقدر يبدأ القرعة بالأمر /draw'
    );
});

bot.onText(/\/join/, (msg) => {
    const chatId = msg.chat.id;
    const userId = msg.from.id;
    if (userId !== 8988818322) {
        return bot.sendMessage(chatId, "الأمر ده خاص بصاحب البوت بس.");
    }
    const name = msg.from.first_name || 'لاعب';

    const tournament = tournaments[chatId];

    if (!tournament) {
        return bot.sendMessage(chatId, 'يا زول أول حاجة اعمل بطولة بالأمر /tour 😂');
    }

    if (tournament.started) {
        return bot.sendMessage(chatId, 'البطولة بدأت خلاص، فاتك التسجيل يا بطل 😅');
    }

    if (tournament.players.some(p => p.id === userId)) {
        return bot.sendMessage(chatId, 'إنت مسجل من قبيل يا زول 😂');
    }

    tournament.players.push({ id: userId, name });

    bot.sendMessage(chatId, `🔥 ${name} انضم للبطولة بنجاح!`);
});

bot.onText(/\/leave/, (msg) => {
    const chatId = msg.chat.id;
    const userId = msg.from.id;
    if (userId !== 8988818322) {
        return bot.sendMessage(chatId, "الأمر ده خاص بصاحب البوت بس.");
    }
    const tournament = tournaments[chatId];

    if (!tournament) {
        return bot.sendMessage(chatId, 'ما في بطولة شغالة هسي.');
    }

    if (tournament.started) {
        return bot.sendMessage(chatId, 'ما ممكن تطلع بعد بداية البطولة 😅');
    }

    const index = tournament.players.findIndex(p => p.id === userId);

    if (index === -1) {
        return bot.sendMessage(chatId, 'إنت ما مسجل أصلاً يا زول 😂');
    }

    const player = tournament.players.splice(index, 1)[0];

    bot.sendMessage(chatId, `${player.name} انسحب من البطولة.`);
});

bot.onText(/\/players/, (msg) => {
    const chatId = msg.chat.id;
    const tournament = tournaments[chatId];

    if (!tournament) {
        return bot.sendMessage(chatId, 'ما في بطولة حالياً. اكتب /tour لإنشاء واحدة.');
    }

    if (tournament.players.length === 0) {
        return bot.sendMessage(chatId, 'لسه ما في لاعبين مسجلين 😅');
    }

    const list = tournament.players
        .map((p, i) => `${i + 1}. ${p.name}`)
        .join('\n');

    bot.sendMessage(
        chatId,
        `🏆 ${tournament.name}\n\n👥 عدد اللاعبين: ${tournament.players.length}\n\n${list}`
    );
});

bot.onText(/\/draw/, (msg) => {
    const chatId = msg.chat.id;
    const userId = msg.from.id;
    if (userId !== 8988818322) {
        return bot.sendMessage(chatId, "الأمر ده خاص بصاحب البوت بس.");
    }
    const tournament = tournaments[chatId];

    if (!tournament) {
        return bot.sendMessage(chatId, 'ما في بطولة عشان نعمل ليها قرعة.');
    }

    if (!isOwner(tournament, userId)) {
        return bot.sendMessage(chatId, 'القرعة دي من اختصاص صاحب البطولة يا زول 😌');
    }

    if (tournament.started) {
        return bot.sendMessage(chatId, 'القرعة اتعملت قبل كده!');
    }

    if (tournament.players.length < 2) {
        return bot.sendMessage(chatId, 'لازم يكون في لاعبين على الأقل عشان نعمل القرعة.');
    }

    tournament.started = true;

    const players = shuffle(tournament.players);
    let result = `🎲 قرعة ${tournament.name}\n\n`;

    for (let i = 0; i < players.length - 1; i += 2) {
        result += `⚔️ ${players[i].name} × ${players[i + 1].name}\n`;
    }

    if (players.length % 2 !== 0) {
        result += `\n🎉 ${players[players.length - 1].name} عنده إعفاء من الجولة دي!`;
    }

    bot.sendMessage(chatId, result);
});

bot.onText(/\/reset/, (msg) => {
    const chatId = msg.chat.id;
    const tournament = tournaments[chatId];

    if (!tournament) {
        return bot.sendMessage(chatId, 'ما في بطولة عشان نصفرها.');
    }

    if (!isOwner(tournament, msg.from.id)) {
        return bot.sendMessage(chatId, 'صاحب البطولة بس هو البقدر يعمل إعادة ضبط.');
    }

    delete tournaments[chatId];

    bot.sendMessage(chatId, '♻️ تم تصفير البطولة! تقدر تبدأ بطولة جديدة بالأمر /tour');
});

// ردود بلانا السودانية العشوائية
const replies = [
    'يا زول إنت داخل البطولة ولا داخل تتفرج؟ 😂',
    'يا سلام عليك، النشاط ده عاجبني شديد ❤️',
    'بالراحة يا جماعة، أنا واحدة بس ما تستعجلوني 😂',
    'الليلة شكلها حتكون منافسة نار 🔥',
    'ياخ خلونا نشوف اللعب التقيل!',
    'أها يا أبطال، ورونا الهمة 😎',
    'أنا متابعة كل حاجة، ما في زول يغش 😂',
    'يا زول ركز في البطولة وخلي الونسة بعدين ❤️'
];

bot.on('message', (msg) => {
    if (!msg.text || msg.text.startsWith('/')) return;

    if (Math.random() < 0.35) {
        const reply = replies[Math.floor(Math.random() * replies.length)];
        bot.sendMessage(msg.chat.id, reply);
    }
});

console.log('Blana Tournament Manager is running 🌸');

