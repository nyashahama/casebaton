// Keeps two sets of stylesheets apart in the live workspace while its pages move to the desk.
//
// The live workspace draws the desk (src/desk/styles) around pages that still use the earlier
// sheets (src/styles, src/brand/base.css). Both sets use plain class names such as .row, .top
// and .modal, so each would restyle the other's markup. The earlier pages render inside a
// `.legacy` element (see src/desk/live-shell.jsx), and this PostCSS step confines each set to
// its side of that boundary:
//
//   earlier sheet   .row { }        ->  :where(.legacy) .row { }
//                   :root { --ink }  ->  :root :where(.legacy) { --ink }
//                   body { font }    ->  body :where(.legacy) { font }
//   desk sheet      .row { }        ->  .row:where(:not(.legacy *)) { }
//
// :where() adds no specificity, so the cascade inside each set is unchanged. Custom properties
// on the earlier :root move to the .legacy element, so a name both sets use (--ink, --panel)
// keeps each set's meaning on its own side. Rules on the earlier html and body keep only what
// the .legacy element should pass to its page (custom properties, colour and type), not page
// layout such as min-height or overflow. Remove this step once no page renders `.legacy`.

const earlier = /\/src\/(styles\/[^/]+|brand\/base)\.css$/;
const desk = /\/src\/desk\/styles\/[^/]+\.css$/;

// The leading compound that names the document root: html, body or :root, with any
// attributes or pseudo-classes on it, as in :root[data-appearance='light'].
const rootCompound = /^(?:html|body|:root)(?:\[[^\]]*\]|:[a-z-]+(?:\([^)]*\))?)*/;
// Trailing pseudo-elements, which must stay last in a selector.
const pseudoElements = /(?:::?(?:before|after|backdrop|placeholder|selection|marker|first-line|first-letter|file-selector-button|-webkit-[a-z-]+)(?:\([^)]*\))?)+$/;

export function scopeEarlier(selector) {
  const root = selector.match(rootCompound)?.[0];
  if (!root) return `:where(.legacy) ${selector}`;
  const rest = selector.slice(root.length);
  return rest.trim() ? `${root} :where(.legacy)${rest}` : `${root} :where(.legacy)`;
}

export function scopeDesk(selector) {
  const tail = selector.match(pseudoElements)?.[0] ?? '';
  return `${selector.slice(0, selector.length - tail.length)}:where(:not(.legacy *))${tail}`;
}

// What an earlier html or body rule may still set on the .legacy element.
const inherited = /^(--|color$|color-scheme$|font|line-height$|letter-spacing$|text-rendering$|-webkit-font-smoothing$|-moz-osx-font-smoothing$)/;
const documentOnly = (selector) => !selector.replace(rootCompound, '').trim();

const inKeyframes = (rule) => rule.parent?.type === 'atrule' && /keyframes$/i.test(rule.parent.name);

export function cssRegions() {
  return {
    postcssPlugin: 'casebaton-css-regions',
    Once(root, { result }) {
      const file = (result.opts.from ?? '').split('?')[0];
      const scope = earlier.test(file) ? scopeEarlier : desk.test(file) ? scopeDesk : null;
      if (!scope) return;
      root.walkRules((rule) => {
        if (inKeyframes(rule)) return;
        if (scope === scopeEarlier && rule.selectors.every(documentOnly)) {
          rule.walkDecls((decl) => { if (!inherited.test(decl.prop)) decl.remove(); });
          if (!rule.nodes.length) return rule.remove();
        }
        rule.selectors = rule.selectors.map(scope);
      });
    },
  };
}
cssRegions.postcss = true;
