const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');

/**
 * Ждёт письмо в Gmail, пришедшее после момента `since`.
 * Проверяет "Входящие" и "Спам" каждые intervalMs, пока не выйдет timeoutMs.
 */
async function waitForEmail({ user, pass, since, timeoutMs = 90000, intervalMs = 5000 }) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const client = new ImapFlow({
      host: 'imap.gmail.com',
      port: 993,
      secure: true,
      auth: { user, pass },
      logger: false,
    });

    await client.connect();
    try {
      for (const folder of ['INBOX', '[Gmail]/Spam']) {
        let lock;
        try {
          lock = await client.getMailboxLock(folder);
        } catch {
          continue; // папки нет (например, другое название спама) — пропускаем
        }

        try {
          // IMAP ищет только по дате (без времени), поэтому берём с запасом в сутки
          const dayBefore = new Date(since.getTime() - 24 * 60 * 60 * 1000);
          const uids = (await client.search({ since: dayBefore }, { uid: true })) || [];

          // Самые новые письма — первыми
          for (const uid of uids.reverse()) {
            const msg = await client.fetchOne(uid, { source: true, internalDate: true }, { uid: true });
            if (!msg || msg.internalDate < since) continue;

            const parsed = await simpleParser(msg.source);
            return {
              folder,
              subject: parsed.subject || '',
              from: parsed.from ? parsed.from.text : '',
              text: parsed.text || '',
              html: parsed.html || '',
            };
          }
        } finally {
          lock.release();
        }
      }
    } finally {
      await client.logout();
    }

    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  throw new Error(`Письмо не пришло за ${timeoutMs / 1000} секунд`);
}

/** Достаёт ссылку из письма (предпочитает ссылки на foodcourt). */
function extractLink(email) {
  const content = `${email.html} ${email.text}`;
  const links = content.match(/https?:\/\/[^\s"'<>]+/g) || [];
  return links.find((link) => link.includes('foodcourt')) || links[0];
}

module.exports = { waitForEmail, extractLink };
