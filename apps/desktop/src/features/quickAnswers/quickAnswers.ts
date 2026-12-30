/** Arithmetic and unit conversions for the address bar, parsed by hand so no code is ever evaluated. */

export type QuickAnswer = { text: string; value: number };

type Dimension = 'length' | 'mass' | 'volume' | 'speed' | 'data' | 'time' | 'temperature';
type Unit = { dimension: Dimension; label: string; factor: number; names: string[] };

// Factors convert to each dimension's base unit: metres, kilograms, litres, metres per second, bytes, seconds.
const UNITS: Unit[] = [
  { dimension: 'length', label: 'mm', factor: 0.001, names: ['mm', 'millimeter', 'millimeters', 'millimetre', 'millimetres'] },
  { dimension: 'length', label: 'cm', factor: 0.01, names: ['cm', 'centimeter', 'centimeters', 'centimetre', 'centimetres'] },
  { dimension: 'length', label: 'm', factor: 1, names: ['m', 'meter', 'meters', 'metre', 'metres'] },
  { dimension: 'length', label: 'km', factor: 1000, names: ['km', 'kilometer', 'kilometers', 'kilometre', 'kilometres'] },
  { dimension: 'length', label: 'in', factor: 0.0254, names: ['in', 'inch', 'inches'] },
  { dimension: 'length', label: 'ft', factor: 0.3048, names: ['ft', 'foot', 'feet'] },
  { dimension: 'length', label: 'yd', factor: 0.9144, names: ['yd', 'yard', 'yards'] },
  { dimension: 'length', label: 'mi', factor: 1609.344, names: ['mi', 'mile', 'miles'] },
  { dimension: 'mass', label: 'mg', factor: 1e-6, names: ['mg', 'milligram', 'milligrams'] },
  { dimension: 'mass', label: 'g', factor: 0.001, names: ['g', 'gram', 'grams'] },
  { dimension: 'mass', label: 'kg', factor: 1, names: ['kg', 'kilogram', 'kilograms'] },
  { dimension: 'mass', label: 'oz', factor: 0.028349523125, names: ['oz', 'ounce', 'ounces'] },
  { dimension: 'mass', label: 'lb', factor: 0.45359237, names: ['lb', 'lbs', 'pound', 'pounds'] },
  { dimension: 'volume', label: 'ml', factor: 0.001, names: ['ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres'] },
  { dimension: 'volume', label: 'l', factor: 1, names: ['l', 'liter', 'liters', 'litre', 'litres'] },
  { dimension: 'volume', label: 'tsp', factor: 0.00492892159375, names: ['tsp', 'teaspoon', 'teaspoons'] },
  { dimension: 'volume', label: 'tbsp', factor: 0.01478676478125, names: ['tbsp', 'tablespoon', 'tablespoons'] },
  { dimension: 'volume', label: 'fl oz', factor: 0.0295735295625, names: ['fl oz', 'fluid ounce', 'fluid ounces'] },
  { dimension: 'volume', label: 'cup', factor: 0.2365882365, names: ['cup', 'cups'] },
  { dimension: 'volume', label: 'pt', factor: 0.473176473, names: ['pt', 'pint', 'pints'] },
  { dimension: 'volume', label: 'qt', factor: 0.946352946, names: ['qt', 'quart', 'quarts'] },
  { dimension: 'volume', label: 'gal', factor: 3.785411784, names: ['gal', 'gallon', 'gallons'] },
  { dimension: 'speed', label: 'm/s', factor: 1, names: ['m/s'] },
  { dimension: 'speed', label: 'km/h', factor: 1000 / 3600, names: ['km/h', 'kmh', 'kph', 'kmph', 'kilometer per hour', 'kilometers per hour'] },
  { dimension: 'speed', label: 'mph', factor: 0.44704, names: ['mph', 'mile per hour', 'miles per hour'] },
  { dimension: 'speed', label: 'kn', factor: 1852 / 3600, names: ['kn', 'knot', 'knots'] },
  { dimension: 'data', label: 'B', factor: 1, names: ['byte', 'bytes'] },
  { dimension: 'data', label: 'KB', factor: 1e3, names: ['kb', 'kilobyte', 'kilobytes'] },
  { dimension: 'data', label: 'MB', factor: 1e6, names: ['mb', 'megabyte', 'megabytes'] },
  { dimension: 'data', label: 'GB', factor: 1e9, names: ['gb', 'gigabyte', 'gigabytes'] },
  { dimension: 'data', label: 'TB', factor: 1e12, names: ['tb', 'terabyte', 'terabytes'] },
  { dimension: 'data', label: 'PB', factor: 1e15, names: ['pb', 'petabyte', 'petabytes'] },
  { dimension: 'data', label: 'KiB', factor: 1024, names: ['kib', 'kibibyte', 'kibibytes'] },
  { dimension: 'data', label: 'MiB', factor: 1024 ** 2, names: ['mib', 'mebibyte', 'mebibytes'] },
  { dimension: 'data', label: 'GiB', factor: 1024 ** 3, names: ['gib', 'gibibyte', 'gibibytes'] },
  { dimension: 'data', label: 'TiB', factor: 1024 ** 4, names: ['tib', 'tebibyte', 'tebibytes'] },
  { dimension: 'time', label: 'ms', factor: 0.001, names: ['ms', 'millisecond', 'milliseconds'] },
  { dimension: 'time', label: 's', factor: 1, names: ['s', 'sec', 'secs', 'second', 'seconds'] },
  { dimension: 'time', label: 'min', factor: 60, names: ['min', 'mins', 'minute', 'minutes'] },
  { dimension: 'time', label: 'h', factor: 3600, names: ['h', 'hr', 'hrs', 'hour', 'hours'] },
  { dimension: 'time', label: 'd', factor: 86400, names: ['d', 'day', 'days'] },
  { dimension: 'time', label: 'wk', factor: 604800, names: ['wk', 'wks', 'week', 'weeks'] },
  { dimension: 'time', label: 'yr', factor: 31557600, names: ['yr', 'yrs', 'year', 'years'] },
  { dimension: 'temperature', label: '°C', factor: 1, names: ['°c', 'c', 'celsius'] },
  { dimension: 'temperature', label: '°F', factor: 1, names: ['°f', 'f', 'fahrenheit'] },
  { dimension: 'temperature', label: 'K', factor: 1, names: ['k', 'kelvin'] },
];

const unitsByName = new Map<string, Unit>();
for (const unit of UNITS) for (const name of unit.names) unitsByName.set(name, unit);

function unitNamed(text: string): Unit | null {
  return unitsByName.get(text.trim().toLowerCase().replace(/\s+/g, ' ')) ?? null;
}

function convert(value: number, from: Unit, to: Unit): number | null {
  if (from.dimension !== to.dimension) return null;
  if (from.dimension !== 'temperature') return value * from.factor / to.factor;
  const kelvin = from.label === '°C' ? value + 273.15 : from.label === '°F' ? (value - 32) * 5 / 9 + 273.15 : value;
  if (to.label === '°C') return kelvin - 273.15;
  if (to.label === '°F') return (kelvin - 273.15) * 9 / 5 + 32;
  return kelvin;
}

function roundTo10(value: number): number {
  return value === 0 ? 0 : Number(value.toPrecision(10));
}

function format(value: number): string {
  return new Intl.NumberFormat('en-US', { maximumSignificantDigits: 10 }).format(roundTo10(value));
}

type Token = number | string;

function tokenize(text: string): Token[] | null {
  const tokens: Token[] = [];
  const number = /\d+\.?\d*|\.\d+/y;
  for (let index = 0; index < text.length;) {
    const char = text[index];
    if (/\s/.test(char)) {
      index++;
      continue;
    }
    number.lastIndex = index;
    const match = number.exec(text);
    if (match) {
      tokens.push(Number(match[0]));
      index += match[0].length;
    } else if ('+-*/^%()'.includes(char)) {
      tokens.push(char);
      index++;
    } else {
      return null;
    }
  }
  return tokens;
}

type Result = { value: number; operations: number };

/** Recursive descent over: sum, product, unary minus, power (right-associative), postfix percent, primary. */
function evaluate(text: string): Result | null {
  const parsed = tokenize(text);
  if (!parsed) return null;
  const tokens: Token[] = parsed;
  let position = 0;
  const finite = (value: number): number => {
    if (!Number.isFinite(value)) throw new RangeError('not a finite result');
    return value;
  };
  const primary = (): Result => {
    const token = tokens[position++];
    if (typeof token === 'number') return { value: token, operations: 0 };
    if (token !== '(') throw new SyntaxError('expected a number or (');
    const inner = sum();
    if (tokens[position++] !== ')') throw new SyntaxError('expected )');
    return inner;
  };
  // A postfix % means "percent of", so 200*15% is 200 * 0.15.
  const postfix = (): Result => {
    let result = primary();
    while (tokens[position] === '%') {
      position++;
      result = { value: result.value / 100, operations: result.operations };
    }
    return result;
  };
  const unary = (): Result => {
    if (tokens[position] !== '-') return power();
    position++;
    const operand = unary();
    // A bare negative number is not an answer on its own; -(2+3) is.
    return { value: -operand.value, operations: operand.operations ? operand.operations + 1 : 0 };
  };
  const power = (): Result => {
    const base = postfix();
    if (tokens[position] !== '^') return base;
    position++;
    const exponent = unary();
    return {
      value: finite(base.value ** exponent.value),
      operations: base.operations + exponent.operations + 1,
    };
  };
  const product = (): Result => {
    let result = unary();
    while (tokens[position] === '*' || tokens[position] === '/') {
      const operator = tokens[position++];
      const right = unary();
      if (operator === '/' && right.value === 0) throw new RangeError('division by zero');
      result = {
        value: finite(operator === '*' ? result.value * right.value : result.value / right.value),
        operations: result.operations + right.operations + 1,
      };
    }
    return result;
  };
  function sum(): Result {
    let result = product();
    while (tokens[position] === '+' || tokens[position] === '-') {
      const operator = tokens[position++];
      const right = product();
      result = {
        value: finite(operator === '+' ? result.value + right.value : result.value - right.value),
        operations: result.operations + right.operations + 1,
      };
    }
    return result;
  }
  try {
    const result = sum();
    return position === tokens.length ? result : null;
  } catch {
    return null;
  }
}

function mathAnswer(text: string): QuickAnswer | null {
  const result = evaluate(text);
  if (!result || result.operations === 0) return null;
  return { text: format(result.value), value: roundTo10(result.value) };
}

function conversionAnswer(text: string): QuickAnswer | null {
  // Each keyword is tried, so "1 in to cm" splits at "to" after "in" fails as a unit.
  for (const separator of text.matchAll(/\s(?=(?:in|to|as)\s)/gi)) {
    const index = separator.index ?? 0;
    const target = unitNamed(text.slice(index + 1).replace(/^\S+/, ''));
    if (!target) continue;
    const source = text.slice(0, index);
    for (let split = 1; split < source.length; split++) {
      const unit = unitNamed(source.slice(split));
      const amount = unit && evaluate(source.slice(0, split));
      if (!unit || !amount) continue;
      const value = convert(amount.value, unit, target);
      if (value === null) return null;
      return { text: `${format(value)} ${target.label}`, value: roundTo10(value) };
    }
  }
  return null;
}

/** Returns the answer to an address bar input, or null when it could be an address, date, phone number or plain number. */
export function quickAnswer(input: string): QuickAnswer | null {
  if (input.length > 200) return null;
  let text = input.trim();
  if (text.endsWith('=')) text = text.slice(0, -1).trim();
  text = text.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
  if (!text) return null;
  // Unspaced digit groups joined by - or / are more likely a date, phone number or version than a sum.
  if (/^\d+(?:[-/]\d+)+$/.test(text)) {
    const groups = text.split(/[-/]/);
    if (groups.length > 2 || groups.some(group => group.length > 2)) return null;
  }
  return conversionAnswer(text) ?? mathAnswer(text);
}
