import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'

// The router brings a new address in as a transition, which the animations between pages are built on.
const transitions = { selector: 'JSXAttribute[name.name="useTransitions"]', message: 'Leave useTransitions as it is: the animations between pages need the router to bring a new address in as a transition.' }
const image = { selector: 'JSXOpeningElement[name.name="img"]', message: 'Show the picture of a work with WorkImage, which picks the light WebP that fits the width.' }

export default tseslint.config(
  // Of the folders beside this file only these are linted. Whatever else a machine keeps here (worktrees, notes) is not the site's.
  { ignores: ['*/', '!src/', '!tests/', '!scripts/', '!public/', '!prototypes/'] },
  { ignores: ['src/data/generated/**', 'public/generated/**', 'output/**', 'prototypes/**/dist/**', 'prototypes/**/verification/**', 'test-results/**', 'playwright-report/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ['**/*.{ts,tsx,js,mjs}'], languageOptions: { globals: { ...globals.browser, ...globals.node } } },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: { ...reactHooks.configs.recommended.rules, 'react-refresh/only-export-components': ['warn', { allowConstantExport: true }], 'no-restricted-syntax': ['error', transitions, image] },
  },
  // (LobbyDoor shows photographs of the lobby, with sizes of their own)
  { files: ['src/components/WorkImage.tsx', 'src/components/LobbyDoor.tsx'], rules: { 'no-restricted-syntax': ['error', transitions] } },
)
