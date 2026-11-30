// @name    Date keyword on this page
// @desc    Adds today's date (or one you type) as a keyword to the page you are on, e.g. 2026-11-30. The smallest script that changes something.
// @change  keywords
// @use     std
// @param   date   text "Date (empty: today)" optional
// @param   prefix text "Text before the date, e.g. 'Meeting '" optional

const std = sn.use('std');
const { date, prefix } = sn.params;
const note = sn.note();

const day = date || std.date.iso(new Date());
if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error(`"${day}" isn't a date like 2026-11-30.`);

const planned = await std.ensureKeyword(note, note.page, `${prefix || ''}${day}`, 'date keyword');
sn.log(planned ? `"${prefix || ''}${day}" for page ${note.page}.` : `Page ${note.page} already has that keyword.`);
