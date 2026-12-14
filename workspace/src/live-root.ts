// The live workspace: the desk's shell (desk/live-shell.jsx) around the signed-in pages in
// App.tsx. The pages keep the original workspace sheets with the desk's palette and type on top
// (styles/identity.css); css-regions.js keeps those sheets and the desk's apart.
import './brand/base.css';
import './styles/workspace.css';
import './styles/shift.css';
import './styles/identity.css';
import './desk/styles/theme.css';
import './desk/styles/desk.css';
import './desk/styles/actions.css';
import './desk/styles/pages.css';
import './desk/styles/mobile.css';
import './desk/styles/live.css';

export { App as Root } from './App';
