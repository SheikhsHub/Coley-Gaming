export interface Puzzle {
  id: string;
  cat: number;
  category: string;
  mechanic: string;
  difficulty: 1 | 2 | 3;
  instructions: string;
  answer: string;
  aliases: string[];
  explanation: string;
  visual: boolean;
  /** A complete SVG document, or '' when the puzzle is text only. */
  art: string;
  /** The same picture with the answer marked. */
  reveal: string;
  sudden: boolean;
}

export const bank: Puzzle[];
export const cats: string[];
