// Filling a string with its values, counted words included. `{n}` is the value itself; `{n|coin|coins}` is the word
// that goes with it. The number of forms picks the rule, so an English fallback inside a Ukrainian screen still
// follows English: two forms are one and other, three are the Ukrainian one (1, 21), few (2 to 4, 22 to 24) and
// many (0, 5 to 20, 25).
export function pluralForm(n: number, forms: string[]): string {
  const a = Math.abs(n);
  if (forms.length < 3) return a === 1 ? forms[0] : forms[forms.length - 1];
  if (a % 10 === 1 && a % 100 !== 11) return forms[0];
  if (a % 10 >= 2 && a % 10 <= 4 && (a % 100 < 12 || a % 100 > 14)) return forms[1];
  return forms[2];
}

export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)((?:\|[^{}|]+)*)\}/g, (all, name: string, forms: string) => {
    if (!(name in vars)) return all;
    return forms ? pluralForm(Number(vars[name]), forms.slice(1).split("|")) : String(vars[name]);
  });
}
