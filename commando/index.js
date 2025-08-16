// ====================
// index.js - الملف الرئيسي المحسن
// ====================

const { Client, GatewayIntentBits, EmbedBuilder, PermissionsBitField, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

// إنشاء البوت مع الصلاحيات المطلوبة
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers
    ]
});

// إعداد قاعدة البيانات
const db = new Database('bot_database.db');

// قناة النتائج المحددة
const RESULTS_CHANNEL_ID = '1266477453421973605';

// إنشاء الجداول المحسنة
db.exec(`
    CREATE TABLE IF NOT EXISTS reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        username TEXT NOT NULL,
        content TEXT NOT NULL,
        status TEXT DEFAULT 'pending',
        reviewer_id TEXT,
        reviewer_name TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS promotion_violations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        username TEXT NOT NULL,
        message_content TEXT NOT NULL,
        action_taken TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS user_stats (
        user_id TEXT PRIMARY KEY,
        total_reports INTEGER DEFAULT 0,
        accepted_reports INTEGER DEFAULT 0,
        rejected_reports INTEGER DEFAULT 0,
        pending_reports INTEGER DEFAULT 0,
        last_report_date DATETIME
    );
`);

// إعدادات افتراضية محسنة
const defaultSettings = {
    'reports_channel': '',
    'kick_channel': '',
    'kicked_role': '',
    'admin_role': 'الإدارة',
    'mod_role': 'المشرفين',
    'results_channel': RESULTS_CHANNEL_ID
};

// إدراج الإعدادات الافتراضية
for (const [key, value] of Object.entries(defaultSettings)) {
    const existing = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    if (!existing) {
        db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(key, value);
    }
}

// كلمات التلميح للترقية المحسنة
const promotionHints = [
    'ابي ترقيه', 'اترقى', 'استاهل ترقيه', 'ابغا ترقيه',
    'وين ترقيتي', 'متى راح اترقى', 'ليش ما اترقيت',
    'ابي رتبه', 'استحق ترقيه', 'ابغا مود', 'ابي ادمن',
    'ترقوني', 'خلاص استاهل', 'اعطوني رتبه'
];

// دالة للحصول على الإعدادات
function getSetting(key) {
    const result = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return result ? result.value : null;
}

// دالة لحفظ الإعدادات
function setSetting(key, value) {
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, value);
}

// دالة التحقق من الصلاحيات المحسنة
function hasPermission(member, requiredRole) {
    if (!member) return false;
    if (member.permissions.has(PermissionsBitField.Flags.Administrator)) return true;

    const adminRole = getSetting('admin_role');
    const modRole = getSetting('mod_role');

    if (requiredRole === 'admin') {
        return member.roles.cache.some(role => role.name === adminRole);
    } else if (requiredRole === 'mod') {
        return member.roles.cache.some(role => 
            role.name === adminRole || role.name === modRole
        );
    }

    return false;
}

// دالة تحديث إحصائيات المستخدم
function updateUserStats(userId) {
    const stats = db.prepare(`
        SELECT 
            COUNT(*) as total,
            SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END) as accepted,
            SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected,
            SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending,
            MAX(created_at) as last_report
        FROM reports WHERE user_id = ?
    `).get(userId);

    db.prepare(`
        INSERT OR REPLACE INTO user_stats 
        (user_id, total_reports, accepted_reports, rejected_reports, pending_reports, last_report_date)
        VALUES (?, ?, ?, ?, ?, ?)
    `).run(userId, stats.total, stats.accepted, stats.rejected, stats.pending, stats.last_report);
}

// إنشاء Embed للتقارير المحسن
function createReportEmbed(report, type = 'info') {
    const colors = {
        pending: 0xFFD700,
        accepted: 0x00FF00,
        rejected: 0xFF0000,
        info: 0x0099FF
    };

    const statusText = {
        pending: '🔄 قيد المراجعة',
        accepted: '✅ مقبول',
        rejected: '❌ مرفوض'
    };

    const embed = new EmbedBuilder()
        .setColor(colors[report.status] || colors.info)
        .setTitle(`📋 تقرير رقم #${report.id}`)
        .addFields(
            { name: '👤 المُرسل', value: `<@${report.user_id}> (${report.username})`, inline: true },
            { name: '📅 التاريخ', value: new Date(report.created_at).toLocaleString('ar-SA'), inline: true },
            { name: '📊 الحالة', value: statusText[report.status] || '🔄 قيد المراجعة', inline: true },
            { name: '📝 المحتوى', value: report.content.length > 1000 ? report.content.substring(0, 1000) + '...' : report.content }
        )
        .setTimestamp()
        .setFooter({ text: 'نظام التقارير الأسطوري' })
        .setThumbnail('https://cdn.discordapp.com/attachments/123456789/attachment.png'); // يمكن تخصيصه

    if (report.reviewer_name && report.status !== 'pending') {
        embed.addFields({
            name: '👨‍⚖️ المُراجع',
            value: `${report.reviewer_name} (<@${report.reviewer_id}>)`,
            inline: true
        });
    }

    return embed;
}

// إنشاء Embed للإحصائيات المحسن
function createStatsEmbed(targetUser = null) {
    if (targetUser) {
        // إحصائيات مستخدم معين
        const userStats = db.prepare(`
            SELECT 
                COUNT(*) as total,
                SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending,
                SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END) as accepted,
                SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected,
                MIN(created_at) as first_report,
                MAX(created_at) as last_report
            FROM reports WHERE user_id = ?
        `).get(targetUser.id);

        const embed = new EmbedBuilder()
            .setColor(0x00D4AA)
            .setTitle(`📊 إحصائيات ${targetUser.username}`)
            .setDescription(`تقارير العضو <@${targetUser.id}>`)
            .addFields(
                { name: '📈 العدد الكلي', value: `\`${userStats.total}\``, inline: true },
                { name: '🔄 قيد المراجعة', value: `\`${userStats.pending}\``, inline: true },
                { name: '✅ المقبولة', value: `\`${userStats.accepted}\``, inline: true },
                { name: '❌ المرفوضة', value: `\`${userStats.rejected}\``, inline: true },
                { name: '📈 معدل القبول', value: `\`${userStats.total > 0 ? Math.round((userStats.accepted / userStats.total) * 100) : 0}%\``, inline: true },
                { name: '📉 معدل الرفض', value: `\`${userStats.total > 0 ? Math.round((userStats.rejected / userStats.total) * 100) : 0}%\``, inline: true }
            )
            .setTimestamp()
            .setFooter({ text: `إحصائيات خاصة بـ ${targetUser.username}` })
            .setThumbnail(targetUser.displayAvatarURL());

        if (userStats.first_report) {
            embed.addFields({ 
                name: '📅 أول تقرير', 
                value: new Date(userStats.first_report).toLocaleDateString('ar-SA'), 
                inline: true 
            });
        }

        if (userStats.last_report) {
            embed.addFields({ 
                name: '📅 آخر تقرير', 
                value: new Date(userStats.last_report).toLocaleDateString('ar-SA'), 
                inline: true 
            });
        }

        return embed;
    }

    // إحصائيات عامة
    const stats = db.prepare(`
        SELECT 
            COUNT(*) as total,
            SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending,
            SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END) as accepted,
            SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected
        FROM reports
    `).get();

    const embed = new EmbedBuilder()
        .setColor(0x00D4AA)
        .setTitle('📊 إحصائيات التقارير الشاملة')
        .setDescription('نظرة عامة على جميع التقارير في السيرفر')
        .addFields(
            { name: '📈 العدد الكلي', value: `\`${stats.total}\``, inline: true },
            { name: '🔄 قيد المراجعة', value: `\`${stats.pending}\``, inline: true },
            { name: '✅ المقبولة', value: `\`${stats.accepted}\``, inline: true },
            { name: '❌ المرفوضة', value: `\`${stats.rejected}\``, inline: true },
            { name: '📈 معدل القبول', value: `\`${stats.total > 0 ? Math.round((stats.accepted / stats.total) * 100) : 0}%\``, inline: true },
            { name: '📉 معدل الرفض', value: `\`${stats.total > 0 ? Math.round((stats.rejected / stats.total) * 100) : 0}%\``, inline: true }
        )
        .setTimestamp()
        .setFooter({ text: 'آخر تحديث' });

    return embed;
}

// معالجة الرسائل المحسنة
client.on('messageCreate', async (message) => {
    // تجاهل رسائل البوتات
    if (message.author.bot) return;

    // فحص التلميح للترقية
    const messageContent = message.content.toLowerCase();
    for (const hint of promotionHints) {
        if (messageContent.includes(hint)) {
            await handlePromotionViolation(message);
            return;
        }
    }

    // معالجة الأوامر
    if (!message.content.startsWith('!')) return;

    const args = message.content.slice(1).trim().split(/ +/);
    const command = args.shift().toLowerCase();

    try {
        switch (command) {
            case 'report':
                await handleReportCommand(message, args);
                break;
            case 'review':
                await handleReviewCommand(message, args);
                break;
            case 'stats':
                await handleStatsCommand(message, args);
                break;
            case 'pending':
                await handlePendingCommand(message);
                break;
            case 'my-reports':
                await handleMyReportsCommand(message);
                break;
            case 'report-details':
                await handleReportDetailsCommand(message, args);
                break;
            case 'config':
                await handleConfigCommand(message, args);
                break;
            case 'help':
                await handleHelpCommand(message);
                break;
        }
    } catch (error) {
        console.error('خطأ في معالجة الأمر:', error);
        const errorEmbed = new EmbedBuilder()
            .setColor(0xFF0000)
            .setTitle('❌ حدث خطأ')
            .setDescription('حدث خطأ أثناء تنفيذ الأمر. يرجى المحاولة مرة أخرى أو التواصل مع الإدارة.')
            .setTimestamp();

        message.reply({ embeds: [errorEmbed], ephemeral: true });
    }
});

// معالجة انتهاك التلميح للترقية المحسن
async function handlePromotionViolation(message) {
    try {
        const kickChannelId = getSetting('kick_channel');
        const kickedRoleId = getSetting('kicked_role');

        // تسجيل الانتهاك في قاعدة البيانات
        db.prepare(`
            INSERT INTO promotion_violations (user_id, username, message_content, action_taken)
            VALUES (?, ?, ?, ?)
        `).run(
            message.author.id,
            message.author.username,
            message.content,
            'role_assigned_and_notification_sent'
        );

        // إعطاء الرتبة المخصصة للمطرودين
        if (kickedRoleId && message.member) {
            const role = message.guild.roles.cache.get(kickedRoleId);
            if (role) {
                await message.member.roles.add(role);
            }
        }

        // إرسال رسالة الطرد الرسمية المحسنة
        const kickEmbed = new EmbedBuilder()
            .setColor(0xFF0000)
            .setTitle('📄 قرار إدارة السيرفر')
            .setDescription(`**إلى:** ${message.author.username}

**الموضوع:** قرار فصل من السيرفر

بعد المراجعة الدقيقة لسلوككم داخل السيرفر ومخالفتكم للقوانين والأنظمة المعمول بها، قررت إدارة السيرفر فصلكم من السيرفر بشكل نهائي ابتداءً من تاريخ ${new Date().toLocaleDateString('ar-SA')}.

🔹 **أسباب الفصل:** تلميح ترقيه

⚠️ **ملاحظات هامة:**
• هذا القرار نهائي ولا يمكن التراجع عنه.
• تمنياتنا لكم بالتوفيق في المستقبل.

**تحياتي**
**اداره كومندو**`)
            .setTimestamp()
            .setFooter({ text: 'إدارة السيرفر' })
            .setThumbnail(message.author.displayAvatarURL());

        // إرسال الرسالة في القناة المخصصة
        if (kickChannelId) {
            const kickChannel = message.guild.channels.cache.get(kickChannelId);
            if (kickChannel) {
                await kickChannel.send({ embeds: [kickEmbed] });
            }
        }

        // حذف الرسالة الأصلية
        await message.delete().catch(console.error);

        // إرسال رسالة تحذيرية مؤقتة محسنة
        const warningEmbed = new EmbedBuilder()
            .setColor(0xFFA500)
            .setTitle('⚠️ تحذير')
            .setDescription(`${message.author}, تم اتخاذ إجراء ضدك بسبب التلميح للترقية.\nسيتم حذف هذه الرسالة خلال 5 ثوان.`)
            .setTimestamp();

        const warningMessage = await message.channel.send({ embeds: [warningEmbed] });

        // حذف رسالة التحذير بعد 5 ثوان
        setTimeout(() => {
            warningMessage.delete().catch(console.error);
        }, 5000);

    } catch (error) {
        console.error('خطأ في معالجة انتهاك التلميح للترقية:', error);
    }
}

// معالجة أمر التقرير المحسن
async function handleReportCommand(message, args) {
    if (args.length === 0) {
        const helpEmbed = new EmbedBuilder()
            .setColor(0xFF6B6B)
            .setTitle('❌ خطأ في استخدام الأمر')
            .setDescription('يرجى كتابة محتوى التقرير بعد الأمر.')
            .addFields({
                name: '💡 مثال صحيح',
                value: '`!report هناك مشكلة في القناة الصوتية`'
            })
            .setTimestamp();

        return message.reply({ embeds: [helpEmbed] });
    }

    const content = args.join(' ');
    if (content.length > 2000) {
        const errorEmbed = new EmbedBuilder()
            .setColor(0xFF6B6B)
            .setTitle('❌ التقرير طويل جداً')
            .setDescription('يرجى اختصار التقرير إلى أقل من 2000 حرف.')
            .addFields({
                name: '📊 العدد الحالي',
                value: `${content.length} حرف`
            })
            .setTimestamp();

        return message.reply({ embeds: [errorEmbed] });
    }

    // إدراج التقرير في قاعدة البيانات
    const result = db.prepare(`
        INSERT INTO reports (user_id, username, content)
        VALUES (?, ?, ?)
    `).run(message.author.id, message.author.username, content);

    const reportId = result.lastInsertRowid;

    // تحديث إحصائيات المستخدم
    updateUserStats(message.author.id);

    // إنشاء Embed للتقرير
    const report = {
        id: reportId,
        user_id: message.author.id,
        username: message.author.username,
        content: content,
        status: 'pending',
        created_at: new Date().toISOString()
    };

    const embed = createReportEmbed(report);

    // إضافة أزرار المراجعة للمشرفين
    const row = new ActionRowBuilder()
        .addComponents(
            new ButtonBuilder()
                .setCustomId(`accept_${reportId}`)
                .setLabel('قبول')
                .setStyle(ButtonStyle.Success)
                .setEmoji('✅'),
            new ButtonBuilder()
                .setCustomId(`reject_${reportId}`)
                .setLabel('رفض')
                .setStyle(ButtonStyle.Danger)
                .setEmoji('❌'),
            new ButtonBuilder()
                .setCustomId(`review_${reportId}`)
                .setLabel('مراجعة')
                .setStyle(ButtonStyle.Secondary)
                .setEmoji('🔄')
        );

    // إرسال التقرير للقناة المخصصة أو نفس القناة
    const reportsChannelId = getSetting('reports_channel');
    const targetChannel = reportsChannelId ? 
        message.guild.channels.cache.get(reportsChannelId) : message.channel;

    if (targetChannel) {
        await targetChannel.send({ embeds: [embed], components: [row] });
    }

    // تأكيد الإرسال للمُرسل - محسن
    const confirmEmbed = new EmbedBuilder()
        .setColor(0x00FF00)
        .setTitle('✅ تم إرسال التقرير بنجاح')
        .setDescription(`تم تسجيل تقريرك برقم #${reportId}. سيتم مراجعته من قبل فريق الإدارة قريباً.`)
        .addFields({ 
            name: '🔍 تتبع التقرير', 
            value: `استخدم الأمر \`!report-details ${reportId}\` لمعرفة حالة تقريرك` 
        })
        .setTimestamp()
        .setThumbnail(message.author.displayAvatarURL());

    // إرسال رد خاص للمُرسل فقط
    await message.reply({ embeds: [confirmEmbed], allowedMentions: { repliedUser: false } });
}

// إرسال نتائج المراجعة للقناة المحددة
async function sendResultToChannel(guild, report, action, reviewer, comment = '') {
    try {
        const resultsChannel = guild.channels.cache.get(RESULTS_CHANNEL_ID);
        if (!resultsChannel) {
            console.log('قناة النتائج غير موجودة');
            return;
        }

        const colors = {
            accepted: 0x00FF00,
            rejected: 0xFF0000
        };

        const actionText = {
            accepted: '✅ تم قبول التقرير',
            rejected: '❌ تم رفض التقرير'
        };

        const resultEmbed = new EmbedBuilder()
            .setColor(colors[action] || 0x0099FF)
            .setTitle('📋 نتيجة مراجعة التقرير')
            .addFields(
                { name: '📊 رقم التقرير', value: `#${report.id}`, inline: true },
                { name: '👤 صاحب التقرير', value: `<@${report.user_id}>`, inline: true },
                { name: '👨‍⚖️ المراجع', value: `<@${reviewer.id}>`, inline: true },
                { name: '📝 المحتوى', value: report.content.length > 500 ? report.content.substring(0, 500) + '...' : report.content },
                { name: '⚡ النتيجة', value: actionText[action] }
            )
            .setTimestamp()
            .setFooter({ text: 'نظام التقارير الأسطوري' })
            .setThumbnail(reviewer.displayAvatarURL());

        if (comment) {
            resultEmbed.addFields({ name: '💬 تعليق المراجع', value: comment });
        }

        await resultsChannel.send({ embeds: [resultEmbed] });
    } catch (error) {
        console.error('خطأ في إرسال النتيجة للقناة:', error);
    }
}

// معالجة أمر المراجعة المحسن
async function handleReviewCommand(message, args) {
    if (!hasPermission(message.member, 'mod')) {
        const noPermEmbed = new EmbedBuilder()
            .setColor(0xFF6B6B)
            .setTitle('❌ ليس لديك صلاحية')
            .setDescription('هذا الأمر متاح للمشرفين والإدارة فقط.')
            .setTimestamp();

        return message.reply({ embeds: [noPermEmbed] });
    }

    if (args.length < 2) {
        const helpEmbed = new EmbedBuilder()
            .setColor(0xFF6B6B)
            .setTitle('❌ خطأ في استخدام الأمر')
            .setDescription('الاستخدام الصحيح للأمر:')
            .addFields({
                name: '💡 الصيغة',
                value: '`!review [رقم التقرير] [قبول/رفض/مراجعة] [تعليق اختياري]`'
            })
            .setTimestamp();

        return message.reply({ embeds: [helpEmbed] });
    }

    const reportId = parseInt(args[0]);
    const action = args[1].toLowerCase();
    const comment = args.slice(2).join(' ');

    if (!reportId || isNaN(reportId)) {
        return message.reply({ 
            embeds: [new EmbedBuilder()
                .setColor(0xFF6B6B)
                .setTitle('❌ رقم التقرير غير صحيح')
                .setDescription('يرجى التأكد من إدخال رقم صحيح.')
                .setTimestamp()]
        });
    }

    const validActions = ['قبول', 'رفض', 'مراجعة', 'accept', 'reject', 'review'];
    if (!validActions.includes(action)) {
        return message.reply({ 
            embeds: [new EmbedBuilder()
                .setColor(0xFF6B6B)
                .setTitle('❌ إجراء غير صحيح')
                .setDescription('الإجراءات المتاحة: **قبول**، **رفض**، أو **مراجعة**')
                .setTimestamp()]
        });
    }

    // البحث عن التقرير
    const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(reportId);
    if (!report) {
        return message.reply({ 
            embeds: [new EmbedBuilder()
                .setColor(0xFF6B6B)
                .setTitle('❌ تقرير غير موجود')
                .setDescription(`لم يتم العثور على تقرير برقم #${reportId}`)
                .setTimestamp()]
        });
    }

    // تحديد الحالة الجديدة
    let newStatus;
    if (['قبول', 'accept'].includes(action)) newStatus = 'accepted';
    else if (['رفض', 'reject'].includes(action)) newStatus = 'rejected';
    else newStatus = 'pending';

    // تحديث التقرير
    db.prepare(`
        UPDATE reports 
        SET status = ?, reviewer_id = ?, reviewer_name = ?, updated_at = CURRENT_TIMESTAMP 
        WHERE id = ?
    `).run(newStatus, message.author.id, message.author.username, reportId);

    // تحديث إحصائيات المستخدم
    updateUserStats(report.user_id);

    // الحصول على التقرير المحدث
    const updatedReport = db.prepare('SELECT * FROM reports WHERE id = ?').get(reportId);
    const embed = createReportEmbed(updatedReport);

    if (comment) {
        embed.addFields({ name: '💬 تعليق المراجع', value: comment });
    }

    await message.reply({ embeds: [embed] });

    // إرسال النتيجة للقناة المحددة (للقبول والرفض فقط)
    if (['accepted', 'rejected'].includes(newStatus)) {
        await sendResultToChannel(message.guild, report, newStatus, message.author, comment);
    }

    // إشعار صاحب التقرير
    try {
        const user = await client.users.fetch(report.user_id);
        const statusText = {
            'accepted': '✅ تم قبول تقريرك',
            'rejected': '❌ تم رفض تقريرك',
            'pending': '🔄 تقريرك قيد المراجعة المتقدمة'
        };

        const colors = {
            'accepted': 0x00FF00,
            'rejected': 0xFF0000,
            'pending': 0xFFD700
        };

        const notificationEmbed = new EmbedBuilder()
            .setColor(colors[newStatus])
            .setTitle(`📋 تحديث حالة التقرير #${reportId}`)
            .setDescription(statusText[newStatus])
            .addFields({ 
                name: '📝 التقرير الأصلي', 
                value: report.content.substring(0, 500) + (report.content.length > 500 ? '...' : '') 
            })
            .setTimestamp()
            .setThumbnail(user.displayAvatarURL());

        if (comment) {
            notificationEmbed.addFields({ name: '💬 ملاحظة من المراجع', value: comment });
        }

        await user.send({ embeds: [notificationEmbed] }).catch(console.error);
    } catch (error) {
        console.log('لا يمكن إرسال إشعار للمستخدم:', error.message);
    }
}

// معالجة أمر الإحصائيات المحسن (يدعم منشن المستخدمين)
async function handleStatsCommand(message, args) {
    if (!hasPermission(message.member, 'mod')) {
        const noPermEmbed = new EmbedBuilder()
            .setColor(0xFF6B6B)
            .setTitle('❌ ليس لديك صلاحية')
            .setDescription('هذا الأمر متاح للمشرفين والإدارة فقط.')
            .setTimestamp();

        return message.reply({ embeds: [noPermEmbed] });
    }

    // التحقق من وجود منشن لمستخدم
    const mentionedUser = message.mentions.users.first();

    if (mentionedUser) {
        // عرض إحصائيات المستخدم المحدد
        const embed = createStatsEmbed(mentionedUser);
        await message.reply({ embeds: [embed] });
    } else if (args.length > 0) {
        // محاولة البحث عن المستخدم بالـ ID
        try {
            const userId = args[0].replace(/[<@!>]/g, '');
            const user = await client.users.fetch(userId);
            const embed = createStatsEmbed(user);
            await message.reply({ embeds: [embed] });
        } catch (error) {
            const errorEmbed = new EmbedBuilder()
                .setColor(0xFF6B6B)
                .setTitle('❌ مستخدم غير موجود')
                .setDescription('لم يتم العثور على المستخدم المحدد.')
                .addFields({
                    name: '💡 طريقة الاستخدام',
                    value: '`!stats` - إحصائيات عامة\n`!stats @المستخدم` - إحصائيات مستخدم معين'
                })
                .setTimestamp();

            await message.reply({ embeds: [errorEmbed] });
        }
    } else {
        // عرض الإحصائيات العامة
        const embed = createStatsEmbed();

        // إضافة إحصائيات إضافية
        const recentStats = db.prepare(`
            SELECT COUNT(*) as count 
            FROM reports 
            WHERE created_at >= datetime('now', '-7 days')
        `).get();

        const topUsers = db.prepare(`
            SELECT user_id, username, COUNT(*) as count
            FROM reports 
            GROUP BY user_id
            ORDER BY count DESC
            LIMIT 5
        `).all();

        const topReviewers = db.prepare(`
            SELECT reviewer_name, COUNT(*) as count
            FROM reports 
            WHERE reviewer_name IS NOT NULL
            GROUP BY reviewer_name
            ORDER BY count DESC
            LIMIT 3
        `).all();

        if (recentStats.count > 0) {
            embed.addFields({ 
                name: '📅 تقارير الأسبوع الماضي', 
                value: `\`${recentStats.count}\``, 
                inline: true 
            });
        }

        if (topUsers.length > 0) {
            const usersText = topUsers.map((u, i) => `${i + 1}. <@${u.user_id}>: ${u.count}`).join('\n');
            embed.addFields({ 
                name: '👥 أنشط المستخدمين', 
                value: usersText,
                inline: false
            });
        }

        if (topReviewers.length > 0) {
            const reviewerText = topReviewers.map((r, i) => `${i + 1}. ${r.reviewer_name}: ${r.count}`).join('\n');
            embed.addFields({ 
                name: '🏆 أنشط المراجعين', 
                value: `\`\`\`${reviewerText}\`\`\``,
                inline: false
            });
        }

        await message.reply({ embeds: [embed] });
    }
}

// معالجة أمر التقارير المعلقة المحسن
async function handlePendingCommand(message) {
    if (!hasPermission(message.member, 'mod')) {
        const noPermEmbed = new EmbedBuilder()
            .setColor(0xFF6B6B)
            .setTitle('❌ ليس لديك صلاحية')
            .setDescription('هذا الأمر متاح للمشرفين والإدارة فقط.')
            .setTimestamp();

        return message.reply({ embeds: [noPermEmbed] });
    }

    const pendingReports = db.prepare(`
        SELECT * FROM reports 
        WHERE status = 'pending' 
        ORDER BY created_at ASC 
        LIMIT 10
    `).all();

    if (pendingReports.length === 0) {
        const embed = new EmbedBuilder()
            .setColor(0x00FF00)
            .setTitle('✅ لا توجد تقارير معلقة')
            .setDescription('جميع التقارير تمت مراجعتها! 🎉')
            .setTimestamp()
            .setThumbnail('https://cdn.discordapp.com/emojis/check_mark.png');

        return message.reply({ embeds: [embed] });
    }

    const embed = new EmbedBuilder()
        .setColor(0xFFD700)
        .setTitle(`🔄 التقارير المعلقة (${pendingReports.length})`)
        .setDescription('التقارير التي تحتاج مراجعة:')
        .setTimestamp();

    pendingReports.forEach((report, index) => {
        const preview = report.content.length > 100 ? report.content.substring(0, 100) + '...' : report.content;
        embed.addFields({
            name: `${index + 1}. #${report.id} - ${report.username}`,
            value: `📅 ${new Date(report.created_at).toLocaleDateString('ar-SA')}\n📝 ${preview}`,
            inline: false
        });
    });

    embed.setFooter({ text: `استخدم !review [رقم] [قبول/رفض] للمراجعة` });

    await message.reply({ embeds: [embed] });
}

// معالجة أمر تقارير المستخدم المحسن (رسائل خاصة)
async function handleMyReportsCommand(message) {
    const userReports = db.prepare(`
        SELECT * FROM reports 
        WHERE user_id = ? 
        ORDER BY created_at DESC 
        LIMIT 10
    `).all(message.author.id);

    if (userReports.length === 0) {
        const noReportsEmbed = new EmbedBuilder()
            .setColor(0x0099FF)
            .setTitle('📋 لا توجد تقارير')
            .setDescription('لم ترسل أي تقارير بعد.')
            .addFields({
                name: '💡 كيفية إرسال تقرير',
                value: '`!report [المحتوى]` - لإرسال تقرير جديد'
            })
            .setTimestamp()
            .setThumbnail(message.author.displayAvatarURL());

        // إرسال رد خاص (ephemeral-style)
        return message.reply({ embeds: [noReportsEmbed], allowedMentions: { repliedUser: false } });
    }

    const embed = new EmbedBuilder()
        .setColor(0x0099FF)
        .setTitle(`📋 تقاريرك (${userReports.length})`)
        .setDescription(`آخر ${Math.min(userReports.length, 10)} تقارير:`)
        .setTimestamp()
        .setThumbnail(message.author.displayAvatarURL());

    userReports.forEach((report, index) => {
        const statusEmoji = {
            pending: '🔄',
            accepted: '✅',
            rejected: '❌'
        };

        const statusText = {
            pending: 'قيد المراجعة',
            accepted: 'مقبول',
            rejected: 'مرفوض'
        };

        const preview = report.content.length > 80 ? report.content.substring(0, 80) + '...' : report.content;

        embed.addFields({
            name: `${index + 1}. ${statusEmoji[report.status]} تقرير #${report.id}`,
            value: `**الحالة:** ${statusText[report.status]}\n**التاريخ:** ${new Date(report.created_at).toLocaleDateString('ar-SA')}\n**المحتوى:** ${preview}`,
            inline: false
        });
    });

    embed.setFooter({ text: 'استخدم !report-details [رقم] لمعرفة التفاصيل الكاملة' });

    // إرسال رد خاص للمستخدم فقط
    await message.reply({ embeds: [embed], allowedMentions: { repliedUser: false } });
}

// معالجة أمر تفاصيل التقرير المحسن (رسائل خاصة)
async function handleReportDetailsCommand(message, args) {
    if (args.length === 0) {
        const helpEmbed = new EmbedBuilder()
            .setColor(0xFF6B6B)
            .setTitle('❌ رقم التقرير مطلوب')
            .setDescription('يرجى تحديد رقم التقرير.')
            .addFields({
                name: '💡 مثال صحيح',
                value: '`!report-details 123`'
            })
            .setTimestamp();

        return message.reply({ embeds: [helpEmbed], allowedMentions: { repliedUser: false } });
    }

    const reportId = parseInt(args[0]);
    if (!reportId || isNaN(reportId)) {
        const errorEmbed = new EmbedBuilder()
            .setColor(0xFF6B6B)
            .setTitle('❌ رقم التقرير غير صحيح')
            .setDescription('يرجى التأكد من إدخال رقم صحيح.')
            .setTimestamp();

        return message.reply({ embeds: [errorEmbed], allowedMentions: { repliedUser: false } });
    }

    const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(reportId);
    if (!report) {
        const notFoundEmbed = new EmbedBuilder()
            .setColor(0xFF6B6B)
            .setTitle('❌ تقرير غير موجود')
            .setDescription(`لم يتم العثور على تقرير برقم #${reportId}`)
            .setTimestamp();

        return message.reply({ embeds: [notFoundEmbed], allowedMentions: { repliedUser: false } });
    }

    // التحقق من الصلاحيات (المشرف أو صاحب التقرير)
    if (!hasPermission(message.member, 'mod') && report.user_id !== message.author.id) {
        const noPermEmbed = new EmbedBuilder()
            .setColor(0xFF6B6B)
            .setTitle('❌ ليس لديك صلاحية')
            .setDescription('يمكنك فقط عرض تفاصيل تقاريرك الخاصة.')
            .setTimestamp();

        return message.reply({ embeds: [noPermEmbed], allowedMentions: { repliedUser: false } });
    }

    const embed = createReportEmbed(report);

    // إضافة معلومات إضافية
    if (report.updated_at !== report.created_at) {
        embed.addFields({
            name: '🔄 آخر تحديث',
            value: new Date(report.updated_at).toLocaleString('ar-SA'),
            inline: true
        });
    }

    // إرسال رد خاص
    await message.reply({ embeds: [embed], allowedMentions: { repliedUser: false } });
}

// معالجة أمر الإعدادات المحسن
async function handleConfigCommand(message, args) {
    if (!hasPermission(message.member, 'admin')) {
        const noPermEmbed = new EmbedBuilder()
            .setColor(0xFF6B6B)
            .setTitle('❌ ليس لديك صلاحية')
            .setDescription('هذا الأمر متاح للإدارة فقط.')
            .setTimestamp();

        return message.reply({ embeds: [noPermEmbed] });
    }

    if (args.length === 0) {
        // عرض الإعدادات الحالية
        const settings = db.prepare('SELECT * FROM settings').all();

        const embed = new EmbedBuilder()
            .setColor(0x0099FF)
            .setTitle('⚙️ إعدادات البوت')
            .setDescription('الإعدادات الحالية للبوت:')
            .setTimestamp();

        settings.forEach(setting => {
            let value = setting.value;
            if (setting.key.includes('channel') && value) {
                value = `<#${value}>`;
            } else if (setting.key.includes('role') && value && setting.key !== 'admin_role' && setting.key !== 'mod_role') {
                const role = message.guild.roles.cache.get(value);
                value = role ? `<@&${role.id}>` : value;
            } else if (!value) {
                value = '`غير محدد`';
            }

            embed.addFields({
                name: `🔧 ${setting.key}`,
                value: value,
                inline: true
            });
        });

        embed.setFooter({ text: 'استخدم !config [المفتاح] [القيمة] للتعديل' });
        return message.reply({ embeds: [embed] });
    }

    if (args.length < 2) {
        const helpEmbed = new EmbedBuilder()
            .setColor(0xFF6B6B)
            .setTitle('❌ خطأ في استخدام الأمر')
            .setDescription('الاستخدام الصحيح:')
            .addFields({
                name: '💡 الصيغة',
                value: '`!config [المفتاح] [القيمة]`'
            }, {
                name: '🔧 المفاتيح المتاحة',
                value: '• `reports_channel` - قناة التقارير\n• `kick_channel` - قناة الطرد\n• `kicked_role` - رتبة المطرودين\n• `admin_role` - اسم رتبة الإدارة\n• `mod_role` - اسم رتبة المشرفين'
            })
            .setTimestamp();

        return message.reply({ embeds: [helpEmbed] });
    }

    const key = args[0].toLowerCase();
    const value = args.slice(1).join(' ');

    const validKeys = ['reports_channel', 'kick_channel', 'kicked_role', 'admin_role', 'mod_role', 'results_channel'];
    if (!validKeys.includes(key)) {
        const errorEmbed = new EmbedBuilder()
            .setColor(0xFF6B6B)
            .setTitle('❌ مفتاح غير صحيح')
            .setDescription(`المفاتيح المتاحة: ${validKeys.join(', ')}`)
            .setTimestamp();

        return message.reply({ embeds: [errorEmbed] });
    }

    // معالجة القيم الخاصة
    let processedValue = value;

    if (key.includes('channel')) {
        // استخراج ID القناة من المنشن
        const channelMatch = value.match(/<#(\d+)>/);
        if (channelMatch) {
            processedValue = channelMatch[1];
        } else {
            // البحث بالاسم
            const channel = message.guild.channels.cache.find(c => c.name === value);
            if (channel) {
                processedValue = channel.id;
            } else {
                const errorEmbed = new EmbedBuilder()
                    .setColor(0xFF6B6B)
                    .setTitle('❌ قناة غير موجودة')
                    .setDescription('لم يتم العثور على القناة. تأكد من صحة الاسم أو استخدم المنشن.')
                    .setTimestamp();

                return message.reply({ embeds: [errorEmbed] });
            }
        }
    } else if (key.includes('role') && key !== 'admin_role' && key !== 'mod_role') {
        // استخراج ID الرتبة من المنشن
        const roleMatch = value.match(/<@&(\d+)>/);
        if (roleMatch) {
            processedValue = roleMatch[1];
        } else {
            // البحث بالاسم
            const role = message.guild.roles.cache.find(r => r.name === value);
            if (role) {
                processedValue = role.id;
            } else {
                const errorEmbed = new EmbedBuilder()
                    .setColor(0xFF6B6B)
                    .setTitle('❌ رتبة غير موجودة')
                    .setDescription('لم يتم العثور على الرتبة. تأكد من صحة الاسم أو استخدم المنشن.')
                    .setTimestamp();

                return message.reply({ embeds: [errorEmbed] });
            }
        }
    }

    // حفظ الإعداد
    setSetting(key, processedValue);

    const successEmbed = new EmbedBuilder()
        .setColor(0x00FF00)
        .setTitle('✅ تم تحديث الإعدادات')
        .addFields({
            name: `🔧 ${key}`,
            value: key.includes('channel') ? `<#${processedValue}>` : 
                   key.includes('role') && key !== 'admin_role' && key !== 'mod_role' ? `<@&${processedValue}>` : 
                   processedValue
        })
        .setTimestamp();

    await message.reply({ embeds: [successEmbed] });
}

// معالجة أمر المساعدة المحسن
async function handleHelpCommand(message) {
    const embed = new EmbedBuilder()
        .setColor(0x00D4AA)
        .setTitle('🤖 مساعدة البوت الأسطوري')
        .setDescription('دليل استخدام البوت الشامل:')
        .setTimestamp()
        .setThumbnail(client.user.displayAvatarURL());

    // أوامر الأعضاء
    embed.addFields({
        name: '👥 أوامر الأعضاء',
        value: '`!report [المحتوى]` - إرسال تقرير جديد\n`!my-reports` - عرض تقاريرك\n`!report-details [رقم]` - تفاصيل تقرير محدد\n`!help` - عرض هذه المساعدة',
        inline: false
    });

    // أوامر المشرفين
    if (hasPermission(message.member, 'mod')) {
        embed.addFields({
            name: '🛡️ أوامر المشرفين',
            value: '`!review [رقم] [قبول/رفض/مراجعة]` - مراجعة التقارير\n`!stats` - عرض الإحصائيات الشاملة\n`!stats @المستخدم` - إحصائيات مستخدم معين\n`!pending` - عرض التقارير المعلقة\n`!report-details [رقم]` - تفاصيل أي تقرير',
            inline: false
        });
    }

    // أوامر الإدارة
    if (hasPermission(message.member, 'admin')) {
        embed.addFields({
            name: '👑 أوامر الإدارة',
            value: '`!config` - عرض الإعدادات الحالية\n`!config [مفتاح] [قيمة]` - تغيير الإعدادات',
            inline: false
        });
    }

    // معلومات إضافية
    embed.addFields(
        {
            name: '🔧 الإعدادات المتاحة',
            value: '• `reports_channel` - قناة التقارير\n• `kick_channel` - قناة الطرد\n• `kicked_role` - رتبة المطرودين\n• `admin_role` - اسم رتبة الإدارة\n• `mod_role` - اسم رتبة المشرفين',
            inline: false
        },
        {
            name: '⚠️ نظام مكافحة التلميح',
            value: 'البوت يراقب تلقائياً الرسائل التي تحتوي على تلميحات للترقية ويتخذ إجراءات فورية.',
            inline: false
        },
        {
            name: '📋 مميزات خاصة',
            value: '• رسائل خاصة للأوامر الشخصية\n• إرسال النتائج لقناة مخصصة\n• إحصائيات مفصلة للمستخدمين\n• نظام أزرار تفاعلي',
            inline: false
        }
    );

    embed.setFooter({ text: 'البوت الأسطوري لإدارة التقارير | تم التطوير بعناية فائقة' });

    await message.reply({ embeds: [embed] });
}

// معالجة أزرار التفاعل المحسن
client.on('interactionCreate', async (interaction) => {
    if (!interaction.isButton()) return;

    const [action, reportId] = interaction.customId.split('_');

    if (!hasPermission(interaction.member, 'mod')) {
        const noPermEmbed = new EmbedBuilder()
            .setColor(0xFF6B6B)
            .setTitle('❌ ليس لديك صلاحية')
            .setDescription('هذا الزر متاح للمشرفين والإدارة فقط.')
            .setTimestamp();

        return interaction.reply({ embeds: [noPermEmbed], ephemeral: true });
    }

    const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(parseInt(reportId));
    if (!report) {
        return interaction.reply({ 
            content: '❌ لم يتم العثور على التقرير.',
            ephemeral: true 
        });
    }

    let newStatus;
    let actionText;
    let color;

    switch (action) {
        case 'accept':
            newStatus = 'accepted';
            actionText = '✅ تم قبول التقرير';
            color = 0x00FF00;
            break;
        case 'reject':
            newStatus = 'rejected';
            actionText = '❌ تم رفض التقرير';
            color = 0xFF0000;
            break;
        case 'review':
            newStatus = 'pending';
            actionText = '🔄 التقرير قيد المراجعة المتقدمة';
            color = 0xFFD700;
            break;
        default:
            return interaction.reply({ content: '❌ إجراء غير صحيح.', ephemeral: true });
    }

    // تحديث التقرير
    db.prepare(`
        UPDATE reports 
        SET status = ?, reviewer_id = ?, reviewer_name = ?, updated_at = CURRENT_TIMESTAMP 
        WHERE id = ?
    `).run(newStatus, interaction.user.id, interaction.user.username, parseInt(reportId));

    // تحديث إحصائيات المستخدم
    updateUserStats(report.user_id);

    // إنشاء Embed محدث
    const updatedReport = db.prepare('SELECT * FROM reports WHERE id = ?').get(parseInt(reportId));
    const embed = createReportEmbed(updatedReport);
    embed.addFields({ 
        name: '⚡ إجراء سريع', 
        value: `${actionText} بواسطة ${interaction.user.username}` 
    });

    // تحديث الرسالة (إزالة الأزرار)
    await interaction.update({ embeds: [embed], components: [] });

    // إرسال النتيجة للقناة المحددة (للقبول والرفض فقط)
    if (['accepted', 'rejected'].includes(newStatus)) {
        await sendResultToChannel(interaction.guild, report, newStatus, interaction.user);
    }

    // إشعار صاحب التقرير
    try {
        const user = await client.users.fetch(report.user_id);
        const statusText = {
            'accepted': '✅ تم قبول تقريرك',
            'rejected': '❌ تم رفض تقريرك',
            'pending': '🔄 تقريرك قيد المراجعة المتقدمة'
        };

        const notificationEmbed = new EmbedBuilder()
            .setColor(color)
            .setTitle(`📋 تحديث حالة التقرير #${reportId}`)
            .setDescription(statusText[newStatus])
            .addFields({ 
                name: '📝 التقرير الأصلي', 
                value: report.content.substring(0, 500) + (report.content.length > 500 ? '...' : '') 
            })
            .setTimestamp()
            .setThumbnail(user.displayAvatarURL());

        await user.send({ embeds: [notificationEmbed] }).catch(console.error);
    } catch (error) {
        console.log('لا يمكن إرسال إشعار للمستخدم:', error.message);
    }
});

// حدث تشغيل البوت المحسن
client.on('ready', () => {
    console.log(`✅ البوت متصل ومستعد! تم تسجيل الدخول باسم ${client.user.tag}`);
    console.log(`🌟 يعمل في ${client.guilds.cache.size} سيرفر`);
    console.log(`👥 يخدم ${client.users.cache.size} مستخدم`);

    // تعيين حالة البوت
    client.user.setPresence({
        activities: [{
            name: 'مراقبة التقارير والترقيات | !help',
            type: 3 // WATCHING
        }],
        status: 'online'
    });

    // تنظيف قاعدة البيانات عند البدء
    console.log('🧹 تنظيف قاعدة البيانات...');
    const oldReports = db.prepare('SELECT COUNT(*) as count FROM reports WHERE created_at < datetime("now", "-30 days")').get();
    if (oldReports.count > 0) {
        console.log(`🗑️ تم العثور على ${oldReports.count} تقرير قديم (أكثر من 30 يوم)`);
    }
});

// معالجة الأخطاء المحسنة
client.on('error', error => {
    console.error('❌ خطأ في البوت:', error);
});

client.on('warn', warn => {
    console.warn('⚠️ تحذير:', warn);
});

process.on('unhandledRejection', error => {
    console.error('❌ خطأ غير معالج:', error);
});

process.on('uncaughtException', error => {
    console.error('❌ استثناء غير معالج:', error);
});

// تسجيل الدخول
client.login(process.env.DISCORD_TOKEN)