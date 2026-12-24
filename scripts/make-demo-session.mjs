// Writes an invented session log. No real project, person or prompt is behind it.
// Needs Node 22.18 or newer, which runs TypeScript files directly.
import { writeFileSync } from 'node:fs';
import { session } from '../test/session.ts';

const s = session('/home/demo/corner-bakery');
const fail = (file, n = 1) => s.bash('npm test', ` FAIL  ${file}\n Tests  ${n} failed | 21 passed`, true);
const pass = (n) => s.bash('npm test', ` Tests  ${n} passed (${n})`);
const look = (...files) => files.forEach(([p, n]) => { s.wait(4); s.read(p, n); });
const grep = () => s.tool('Grep', { pattern: 'x' }, 'x');

s.prompt('Customers get the wrong discount when they buy twelve rolls.');
s.wait(20);
look(['src/cart/cart.ts', 210], ['src/cart/price.ts', 140]);
s.launch('scout', 'Explore', 'Find every discount rule');
s.wait(15); s.as('scout', () => { grep(); look(['src/shop/product.ts', 88], ['src/shop/catalog.ts', 320], ['src/lib/money.ts', 52], ['src/cart/discount.ts', 64]); });
s.edit('test/cart.test.ts', 160, 24, 0);
s.wait(15); fail('test/cart.test.ts');
s.wait(30); s.agentDone('scout');
s.wait(60); s.edit('src/cart/discount.ts', 64, 18, 9);
s.wait(40); s.edit('src/cart/price.ts', 140, 31, 12);
s.wait(20); pass(23);
s.wait(10); s.bash('git commit -am "x"', 'ok');

s.wait(600);
s.prompt('Build a loyalty app: collect stamps, get a free loaf.');
s.wait(40); look(['src/api/client.ts', 110], ['src/checkout/checkout.ts', 260]);
s.wait(60); s.launch('api', 'general-purpose', 'Build the stamp API');
s.wait(5); s.launch('app', 'general-purpose', 'Build the loyalty screens');
s.wait(5); s.launch('words', 'general-purpose', 'Translate all texts');
s.wait(5); s.background('dev', 'npm run build -- --watch', 'Keep the app building');
s.wait(20); s.as('api', () => { s.read('src/api/client.ts', 110); });
s.as('app', () => { s.read('src/ui/Button.tsx', 44); });
s.as('words', () => { s.read('src/i18n/en.json', 210); });
s.wait(60); s.as('api', () => { s.write('src/loyalty/stamps.ts', 120); });
s.wait(40); s.as('app', () => { s.write('src/loyalty/StampCard.tsx', 180); });
s.wait(20); s.as('words', () => { s.edit('src/i18n/en.json', 210, 24, 0); });
s.wait(50); s.as('api', () => { s.write('src/loyalty/rewards.ts', 90); });
s.wait(30); s.as('words', () => { s.edit('src/i18n/de.json', 210, 24, 0); });
s.wait(30); s.as('app', () => { s.write('src/loyalty/LoyaltyApp.tsx', 240); });
s.wait(20); s.agentDone('words');
s.wait(30); s.as('api', () => { s.edit('src/api/client.ts', 110, 28, 4); });
s.wait(40); s.as('api', () => { s.write('test/loyalty.test.ts', 140); });
s.wait(15); s.as('api', () => { fail('src/loyalty/rewards.ts', 2); });
s.wait(50); s.as('api', () => { s.edit('src/loyalty/rewards.ts', 90, 22, 9); });
s.wait(30); s.as('app', () => { s.edit('src/ui/Button.tsx', 44, 12, 3); });
s.wait(20); s.as('api', () => { pass(31); });
s.wait(20); s.agentDone('api');
s.wait(20); s.agentDone('app');
s.wait(30); s.edit('src/checkout/checkout.ts', 260, 34, 6);
s.wait(10); s.taskDone('dev');
s.wait(10); s.bash('git commit -am "x"', 'ok');

s.wait(1500);
s.prompt('The order page is a mess. Split it up and check the result twice.');
s.wait(30); s.read('src/orders/OrderPage.tsx', 940);
s.wait(100); s.launch('split', 'general-purpose', 'Split the order page');
s.wait(5); s.launch('review', 'Explore', 'Review the split');
s.wait(5); s.background('suite', 'npm test', 'Run the full test suite');
for (const [f, n] of [['OrderList', 210], ['OrderFilters', 140], ['OrderDetails', 260], ['useOrders', 85]]) {
  s.wait(45); s.as('split', () => { s.write(`src/orders/${f}.${f.startsWith('use') ? 'ts' : 'tsx'}`, n); });
  s.wait(10); s.as('review', () => { s.read(`src/orders/${f}.${f.startsWith('use') ? 'ts' : 'tsx'}`, n); });
}
s.wait(40); s.as('split', () => { s.edit('src/orders/OrderPage.tsx', 940, 60, 790); });
s.wait(10); s.taskDone('suite', 1);
s.wait(40); s.as('split', () => { s.edit('src/orders/OrderFilters.tsx', 140, 16, 9); });
s.wait(20); s.agentDone('review');
s.wait(30); s.as('split', () => { s.edit('src/orders/useOrders.ts', 85, 24, 10); });
s.wait(20); s.agentDone('split');
s.wait(20); s.write('docs/orders.md', 64);
s.wait(15); pass(44);
s.wait(10); s.bash('git commit -am "x"', 'ok');

writeFileSync('examples/demo-session.jsonl', s.lines.join('\n') + '\n');
