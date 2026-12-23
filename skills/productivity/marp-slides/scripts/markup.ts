// Markdown に直接書いた HTML / SVG から、同じ属性を2回持つタグを探す。
// ブラウザは2回目の属性を黙って捨てるため、見た目だけでは原因に気づきにくい。
const tagPattern = /<([a-z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/gi;
const attributePattern = /([^\s"'<>/=]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?/g;

export function duplicateAttributes(markdown: string): string[] {
  const markup = markdown
    .replace(/^ {0,3}(`{3,}|~{3,})[\s\S]*?^ {0,3}\1[`~]*[ \t]*$/gm, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(`+)(?!`)[^\n]*?[^`\n]\1(?!`)/g, '');
  return [...markup.matchAll(tagPattern)].flatMap(([, tag, attributes]) => {
    const names = [...attributes.matchAll(attributePattern)].map(([, name]) => name.toLowerCase());
    const repeated = new Set(names.filter((name, index) => names.indexOf(name) !== index));
    return [...repeated].map((name) => `<${tag}> の ${name}`);
  });
}
