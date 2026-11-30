// @name    Remove keywords
// @desc    Removes keywords from a note: the ones you list, and all starting with a prefix. You confirm the removals at Apply and can undo them.
// @read    param:note
// @delete  keywords in param:note
// @use     std
// @param   note   note "From note" default:current
// @param   words  text "These keywords (a, b, …)" optional
// @param   prefix text "And all starting with" optional

const std = sn.use('std');
const { note, words, prefix } = sn.params;
const listed = words ? words.split(',').map(std.text.clean).filter(Boolean) : [];
if (!listed.length && !prefix) throw new Error('Give keywords to remove or a prefix.');

const matches = text =>
  listed.some(w => std.kw.same(w, text)) || (!!prefix && std.kw.norm(text).startsWith(std.kw.norm(prefix)));

for (const { page, text } of await note.keywords()) {
  if (!matches(text)) continue;
  sn.plan.removeKeyword(note, page, text);
  sn.count('keywords to remove');
}
