// @name Keywords from folder and file name
// @desc Adds the folder name and a date found in the file name as keywords on page 1.
// @read folder:Note/Work
// @change keywords in folder:Note/Work
//
// Example: Note/Work/Kunde A/2026-11-12 Kickoff.note
//   -> keywords "Kunde A" and "2026-11-12" on page 1 (if not there yet)

// ---- edit these lines ----
const FOLDER = 'Note/Work';
const ADD_FOLDER_NAME = true;      // the note's own folder ("Kunde A")
const ADD_PARENT_FOLDERS = false;  // also every folder between FOLDER and the note
const ADD_DATE = true;             // YYYY-MM-DD or YYYYMMDD or DD.MM.YYYY in the file name
const PAGE = 1;
// --------------------------

const MAX = 43;   // Supernote's keyword length limit

function dateFromName(name) {
  let m = name.match(/(\d{4})-(\d{2})-(\d{2})/) || name.match(/(?:^|\D)(\d{4})(\d{2})(\d{2})(?:\D|$)/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = name.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}

const notes = await sn.notes({ folder: FOLDER, recursive: true });
let added = 0;

for (const note of notes) {
  const wanted = [];
  const below = note.folder.slice(FOLDER.length).split('/').filter(Boolean);   // folders under FOLDER
  if (ADD_PARENT_FOLDERS) wanted.push(...below.slice(0, -1));
  if (ADD_FOLDER_NAME && below.length) wanted.push(below[below.length - 1]);
  if (ADD_DATE) {
    const d = dateFromName(note.name);
    if (d) wanted.push(d);
  }

  const existing = (await note.keywords()).filter(k => k.page === PAGE).map(k => k.text.toLowerCase());
  for (const text of wanted) {
    if (existing.includes(text.toLowerCase())) continue;
    if (text.length > MAX) { sn.log(`skipped, too long: "${text}" (${note.name})`); continue; }
    sn.plan.addKeyword(note, PAGE, text);
    existing.push(text.toLowerCase());
    added++;
  }
}

sn.log(`${added} keywords proposed for ${notes.length} notes`);
