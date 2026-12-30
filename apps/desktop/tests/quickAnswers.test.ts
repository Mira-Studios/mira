import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quickAnswer } from '../src/features/quickAnswers/quickAnswers.ts';
import { getAddressAnswer, getAddressSuggestions } from '../src/features/history/addressSuggestions.ts';

test('evaluates arithmetic with precedence, parentheses, powers, percent and unary minus', () => {
  assert.deepEqual(quickAnswer('12*8'), { text: '96', value: 96 });
  assert.deepEqual(quickAnswer('12 × 8 ='), { text: '96', value: 96 });
  assert.equal(quickAnswer('7 ÷ 2')?.text, '3.5');
  assert.equal(quickAnswer('2 + 3 * 4')?.text, '14');
  assert.equal(quickAnswer('(2 + 3) * 4')?.text, '20');
  assert.equal(quickAnswer('2^3^2')?.text, '512');
  assert.equal(quickAnswer('-2^2')?.text, '-4');
  assert.equal(quickAnswer('2^-2')?.text, '0.25');
  assert.equal(quickAnswer('-(2+3)')?.text, '-5');
  assert.equal(quickAnswer('200*15%')?.text, '30');
  assert.equal(quickAnswer('9.99*3')?.text, '29.97');
  assert.equal(quickAnswer('.5+.5')?.text, '1');
  assert.equal(quickAnswer('2 * -3')?.text, '-6');
});

test('keeps floating point noise out of results', () => {
  assert.equal(quickAnswer('0.1+0.2')?.text, '0.3');
  assert.equal(quickAnswer('10/3')?.text, '3.333333333');
  assert.equal(quickAnswer('1/3')?.value, 0.3333333333);
  assert.equal(quickAnswer('1.1*1.1')?.text, '1.21');
});

test('formats big numbers with grouping', () => {
  assert.equal(quickAnswer('1000000*1000000')?.text, '1,000,000,000,000');
  assert.equal(quickAnswer('2^10')?.text, '1,024');
});

test('answers the ambiguous short forms but not date, phone, IP or version shapes', () => {
  assert.equal(quickAnswer('10/8')?.text, '1.25');
  assert.equal(quickAnswer('9-5')?.text, '4');
  for (const value of ['192.168.1.1', '2026-12-30', '1/2/2026', '555-1234', '555-123-4567', '1.2.3', '10.8', '(555) 123-4567', '+1 555 123 4567', '12:30', '1e5', '1,000+1']) {
    assert.equal(quickAnswer(value), null, value);
  }
});

test('returns null for plain numbers, addresses, unfinished, invalid and oversized input', () => {
  for (const value of ['', '   ', '=', '42', '-5', '50%', '3.14', 'example.com', 'localhost:3000', 'mira://settings', '2+', '*2', '(2+3', '2+3)', '2 3', '2==', '1/0', '5 % 0', '0^-1', '2^1024', 'a+b', '2*'.repeat(101)]) {
    assert.equal(quickAnswer(value), null, JSON.stringify(value));
  }
  assert.equal(quickAnswer(`${'1+'.repeat(99)}1`)?.text, '100', '199 characters still answer');
  assert.equal(quickAnswer(`${'1+'.repeat(100)}1`), null, 'over 200 characters');
});

test('converts units with singular, plural, abbreviations and in, to or as', () => {
  assert.equal(quickAnswer('5 km in miles')?.text, '3.106855961 mi');
  assert.equal(quickAnswer('5km to mi')?.text, '3.106855961 mi');
  assert.equal(quickAnswer('1 mile as km')?.text, '1.609344 km');
  assert.equal(quickAnswer('2 feet in inches')?.text, '24 in');
  assert.equal(quickAnswer('3 pounds in kg')?.text, '1.36077711 kg');
  assert.equal(quickAnswer('1 lb in oz')?.text, '16 oz');
  assert.equal(quickAnswer('5 fl oz in ml')?.text, '147.8676478 ml');
  assert.equal(quickAnswer('1 gal in cups')?.text, '16 cup');
  assert.equal(quickAnswer('2 hours in minutes')?.text, '120 min');
  assert.equal(quickAnswer('1 gb in mb')?.text, '1,000 MB');
  assert.equal(quickAnswer('1 GiB in MiB')?.text, '1,024 MiB');
  assert.equal(quickAnswer('60 mph in km/h')?.text, '96.56064 km/h');
  assert.equal(quickAnswer('12 * 8 km in m')?.text, '96,000 m');
  assert.equal(quickAnswer('10 / 8 km in m')?.text, '1,250 m');
  assert.equal(quickAnswer('1 in to cm')?.text, '2.54 cm');
  assert.equal(quickAnswer('1.5km in ft')?.text, '4,921.259843 ft');
});

test('converts temperatures between C, F and K', () => {
  assert.equal(quickAnswer('100 C in F')?.text, '212 °F');
  assert.equal(quickAnswer('32 f in c')?.text, '0 °C');
  assert.equal(quickAnswer('0 celsius in kelvin')?.text, '273.15 K');
  assert.equal(quickAnswer('300 K in fahrenheit')?.text, '80.33 °F');
});

test('rejects conversions between different dimensions and unknown units', () => {
  for (const value of ['5 m in s', '5 km in', '5 kg', '5 furlongs in m', '5 km in furlongs', '5 kib in b', '5 km in km/s']) {
    assert.equal(quickAnswer(value), null, value);
  }
});

test('the answer row is extra and never the first suggestion or the default choice', () => {
  const history = [{ title: 'Twelve', url: 'https://12.example/' }];
  const plain = getAddressSuggestions('12*8', [], history);
  assert.equal(plain[plain.length - 1].kind, 'search', 'existing rows keep their order');
  assert.equal(plain.some(suggestion => suggestion.kind === 'answer'), false);
  assert.deepEqual(getAddressAnswer('12*8'), { title: '96', value: '96', kind: 'answer' });
  assert.equal(getAddressAnswer('example'), null);
  assert.equal(getAddressSuggestions('12*8', [], history)[0].value, plain[0].value);
});
