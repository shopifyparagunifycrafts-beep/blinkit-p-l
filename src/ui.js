// Late-bound render hook so view modules do not import main.js (avoids a cycle).
export const ui = { render: () => {} };
