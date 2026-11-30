/**
 * Every limit a script author meets, in one place (technical-design-0.2.md §19, design-ai-skill.md §4):
 * the code and the generated AI skill read them from here, so there is one copy of each. Pure.
 */

/** Script time a run may use before it is stopped (reading notes for the script doesn't count). */
export const SCRIPT_BUDGET_MS = 5 * 60 * 1000;

/** The script API level, `sn.version` (libraries design LR9): 1 = MVP (pages from 0), 2 = 0.2.0. */
export const SN_API_LEVEL = 2;

/** The most changes one run may propose. */
export const MAX_CHANGES = 5000;

/** Output files one run may write, and their total size (UTF-8 bytes). */
export const MAX_OUTPUT_FILES = 20;
export const MAX_OUTPUT_BYTES = 5 * 1024 * 1024;

/**
 * Output file names: letters, digits, space, `.`, `-`, `_`, not starting with a dot or a space, with an
 * extension of 1 to 10 letters or digits (technical-design-files-on-device.md §5). Any extension; .txt is
 * the one the Supernote's text editor opens.
 */
export const OUTPUT_FILE_NAME = /^[A-Za-z0-9_-][A-Za-z0-9 ._-]{0,79}\.[A-Za-z0-9]{1,10}$/;

/** Output folder names below EXPORT/SuperRunner/Outputs/ (one level). */
export const OUTPUT_FOLDER_NAME = /^[A-Za-z0-9 _-]{1,60}$/;

/** Results rows one run keeps for the Results tab (more are counted, and stay in the log). */
export const MAX_RESULT_ROWS = 2000;

/** Characters one result row's text keeps. */
export const MAX_RESULT_TEXT = 500;

/**
 * The standard top-level folders of the Supernote's storage that rights may name (folders below them
 * included). Notes can live in any of them.
 */
export const STORAGE_ROOTS = ['Note', 'Document', 'INBOX', 'EXPORT', 'SCREENSHOT', 'MyStyle'] as const;

/** Notes `sn.notes()` lists at most in one call. */
export const MAX_LISTED_NOTES = 5000;

/** Supernote's keyword length limit (insertKeyWord refuses longer ones). */
export const MAX_KEYWORD_LENGTH = 43;

/** Parameters one script may declare (`// @param`, design-script-parameters.md §3). */
export const MAX_PARAMS = 12;

/** Characters a text parameter keeps (after trimming). */
export const MAX_PARAM_TEXT = 200;

/** File types a `file` parameter may pick, and the largest file `file.text()` reads (UTF-8 bytes). */
export const PARAM_FILE_TYPES = ['txt', 'md', 'csv', 'json'] as const;
export const MAX_PARAM_FILE_BYTES = 1024 * 1024;

/** SuperRunner's input folder: files here are always readable through a `file` parameter. */
export const DATA_FOLDER = 'EXPORT/SuperRunner/Data';

/**
 * The subfolder of Scripts/ and Data/ that holds the bundled examples, always overwritten by SuperRunner
 * (technical-design-examples-and-parsing.md §5). Same name as SuperRunnerPaths.EXAMPLES.
 */
export const EXAMPLES_FOLDER = 'Examples';

/** The Data and Outputs tabs: the most of a file they read and show, and the most files they list. */
export const VIEW_MAX_BYTES = 1024 * 1024;
export const OWN_FILES_MAX = 1000;

/** Scripts whose last parameter values settings.json keeps (oldest dropped first). */
export const LAST_PARAMS_MAX = 100;
