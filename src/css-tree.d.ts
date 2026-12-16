// css-tree'nin kullanılan parçaları (paket kendi türlerini taşımaz).
declare module 'css-tree/tokenizer' {
  export function tokenize(source: string, onToken: (type: number, start: number, end: number) => void): void;
  export const tokenTypes: Record<
    | 'EOF' | 'Ident' | 'Function' | 'AtKeyword' | 'Hash' | 'String' | 'BadString' | 'Url' | 'BadUrl' | 'Delim' | 'Number' | 'Percentage' | 'Dimension'
    | 'WhiteSpace' | 'CDO' | 'CDC' | 'Colon' | 'Semicolon' | 'Comma' | 'LeftSquareBracket' | 'RightSquareBracket' | 'LeftParenthesis' | 'RightParenthesis'
    | 'LeftCurlyBracket' | 'RightCurlyBracket' | 'Comment',
    number
  >;
}
declare module 'css-tree/utils' {
  interface Codec { decode(source: string): string }
  export const ident: Codec;
  export const string: Codec;
  export const url: Codec;
}
