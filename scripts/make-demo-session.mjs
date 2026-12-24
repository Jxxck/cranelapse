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
s.wait(20); grep();
look(['src/cart/cart.ts', 210], ['src/cart/price.ts', 140], ['src/cart/discount.ts', 64], ['src/cart/index.ts', 12],
  ['src/shop/product.ts', 88], ['src/shop/catalog.ts', 320], ['test/cart.test.ts', 160], ['package.json', 41]);
s.wait(40); pass(22);
s.wait(60); s.edit('test/cart.test.ts', 160, 24, 0);
s.wait(15); fail('test/cart.test.ts');
look(['src/cart/discount.ts', 64], ['src/lib/money.ts', 52]);
s.wait(90); s.edit('src/cart/discount.ts', 64, 18, 9);
s.wait(15); fail('src/cart/price.ts');
s.wait(70); s.edit('src/cart/price.ts', 140, 31, 12);
s.edit('src/lib/money.ts', 52, 14, 2);
s.wait(20); pass(23);
s.wait(10); s.bash('git commit -am "x"', 'ok');

s.wait(600);
s.prompt('Now add free delivery from 40 euros.');
s.wait(30); grep();
look(['src/delivery/zones.ts', 96], ['src/delivery/slots.ts', 180], ['src/checkout/checkout.ts', 260], ['src/checkout/summary.tsx', 150],
  ['src/ui/Button.tsx', 44], ['src/ui/Price.tsx', 38], ['src/i18n/en.json', 210], ['src/i18n/de.json', 210]);
s.wait(120); s.write('src/delivery/fee.ts', 72);
s.wait(50); s.write('src/delivery/free-from.ts', 38);
s.wait(40); s.edit('src/checkout/checkout.ts', 260, 42, 11);
s.wait(30); s.edit('src/checkout/summary.tsx', 150, 36, 8);
s.wait(20); s.write('src/ui/DeliveryHint.tsx', 58);
s.edit('src/i18n/en.json', 210, 6, 0); s.edit('src/i18n/de.json', 210, 6, 0);
s.wait(30); s.write('test/delivery.test.ts', 120);
s.wait(20); fail('src/checkout/checkout.ts', 3);
look(['src/checkout/checkout.ts', 291], ['src/delivery/fee.ts', 72]);
s.wait(80); s.edit('src/checkout/checkout.ts', 291, 22, 17);
s.wait(25); s.edit('src/delivery/fee.ts', 72, 19, 4);
s.wait(15); fail('test/delivery.test.ts');
s.wait(45); s.edit('src/delivery/fee.ts', 87, 5, 3);
s.wait(15); pass(31);
s.bash('npm run build', 'ok');
s.wait(10); s.bash('git commit -am "x"', 'ok');

s.wait(1500);
s.prompt('The order page is a mess. Split it up.');
s.wait(30);
look(['src/orders/OrderPage.tsx', 940], ['src/orders/api.ts', 130], ['src/orders/status.ts', 70], ['src/ui/Table.tsx', 170],
  ['src/ui/Dialog.tsx', 120], ['src/api/client.ts', 110], ['src/api/errors.ts', 60]);
s.wait(200);
for (const [f, n] of [['OrderList', 210], ['OrderRow', 90], ['OrderFilters', 140], ['OrderDetails', 260], ['OrderTimeline', 120], ['useOrders', 85]]) {
  s.wait(45); s.write(`src/orders/${f}.${f.startsWith('use') ? 'ts' : 'tsx'}`, n);
}
s.wait(60); s.edit('src/orders/OrderPage.tsx', 940, 60, 790);
s.wait(20); s.edit('src/orders/api.ts', 130, 28, 14);
s.wait(20); s.edit('src/ui/Table.tsx', 170, 46, 20);
s.wait(15); fail('src/orders/OrderFilters.tsx', 2);
s.wait(60); s.edit('src/orders/OrderFilters.tsx', 140, 16, 9);
s.wait(20); s.write('test/orders.test.tsx', 190);
s.wait(25); fail('src/orders/useOrders.ts');
s.wait(70); s.edit('src/orders/useOrders.ts', 85, 24, 10);
s.wait(15); pass(44);
s.wait(20); s.write('docs/orders.md', 64); s.edit('README.md', 90, 12, 3);
s.bash('git commit -am "x"', 'ok');

writeFileSync('examples/demo-session.jsonl', s.lines.join('\n') + '\n');
