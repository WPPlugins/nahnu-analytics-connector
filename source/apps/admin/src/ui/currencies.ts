/** Every currency the browser knows, with its name, most used first. */
export function currencies(current: string): [string, string][] {
  const common = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'JPY', 'CNY', 'INR', 'BRL', 'MXN', 'ZAR', 'AED', 'SGD', 'HKD'];
  const all = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('currency') ?? common;
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames(undefined, { type: 'currency' });
  } catch {
    names = null;
  }
  const label = (c: string) => names?.of(c) ?? c;
  const rest = all.filter((c) => !common.includes(c)).sort();
  const list = [...common, ...rest];
  if (current && !list.includes(current)) list.unshift(current);
  return list.map((c) => [c, label(c)]);
}
