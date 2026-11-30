/**
 * Lint rules, after Kept GTD's: layers (what each folder under src/ may import) plus SuperRunner's
 * write rules (docs/dev/history/technical-design-mvp.md §3.4.5): only src/supernote/ talks to the
 * SDK's file and note calls, and only runner/gates.ts may open an apply (beginApply).
 */
const RN_AND_SDK = ['react', 'react-native', 'react-native-*', '@react-native*/**', 'sn-plugin-lib'];
const SDK_WRITES = {
  name: 'sn-plugin-lib',
  importNames: ['PluginFileAPI', 'PluginNoteAPI', 'PluginCommAPI', 'FileUtils'],
  message: 'SDK file and note calls go through src/supernote/ only.',
};
const restrict = (patterns, message, sdk = true) => ({
  'no-restricted-imports': ['error', {paths: sdk ? [SDK_WRITES] : [], patterns: patterns.length ? [{group: patterns, message}] : []}],
});

module.exports = {
  root: true,
  extends: '@react-native',
  // The spikes (S0, I0) are throwaway plugins with their own rules; generated files and the skill's plain-node validator aren't app code.
  ignorePatterns: ['spike-s0/', 'spike-i2/', 'src/generated/', 'src/stdlib/std.generated.ts', 'skills/', 'skill-src/validate/', 'docs/dev/escape-probes/'],
  rules: {
    // One-line `if (x) return y;` is the house style; braces only when a branch spans lines.
    curly: ['warn', 'multi-line'],
    // `void promise` marks a deliberate fire-and-forget call.
    'no-void': ['warn', {allowAsStatement: true}],
    ...restrict([], ''),
  },
  overrides: [
    {
      // User scripts, test scripts and bundled libraries: run by SuperRunner with `sn` (and `exports`) in scope,
      // top-level await and return allowed.
      files: ['examples/scripts/**/*.js', 'docs/dev/test-scripts/**/*.js', 'src/stdlib/*.js'],
      globals: {sn: 'readonly', exports: 'writable'},
      parserOptions: {
        sourceType: 'script',
        babelOptions: {parserOpts: {allowAwaitOutsideFunction: true, allowReturnOutsideFunction: true}},
      },
      rules: {'no-unused-vars': 'off'},
    },
    {
      files: ['src/domain/**'],
      rules: restrict(
        [...RN_AND_SDK, '**/runner/**', '**/supernote/**', '**/ui/**', '**/screens/**', '**/utils/**'],
        'domain/ is pure: no React Native, no sn-plugin-lib, no I/O, no imports from the other layers.',
      ),
    },
    {
      files: ['src/utils/**'],
      rules: restrict(['**/runner/**', '**/supernote/**', '**/ui/**', '**/screens/**'], 'utils/ stands below every other layer.'),
    },
    {
      files: ['src/supernote/**'],
      rules: restrict(['**/runner/**', '**/ui/**', '**/screens/**'], 'supernote/ wraps the device; it never reaches up.', false),
    },
    {
      files: ['src/runner/**'],
      rules: restrict(['**/ui/**', '**/screens/**'], 'runner/ never imports from ui/ or screens/.'),
    },
    {
      files: ['src/ui/**'],
      rules: restrict(['**/screens/**'], 'ui/ holds shared building blocks; screens import them, not the other way round.'),
    },
    {
      files: ['src/**', 'App.tsx'],
      excludedFiles: ['src/runner/gates.ts', 'src/supernote/**'],
      rules: {
        'no-restricted-syntax': [
          'error',
          {selector: "ImportSpecifier[imported.name='beginApply']", message: 'Only runner/gates.ts may open an apply (beginApply).'},
        ],
      },
    },
  ],
};
