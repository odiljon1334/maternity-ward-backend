import { uzNumberToWords } from './uz-words.util';

describe('uzNumberToWords', () => {
  it.each([
    [0, 'nol'],
    [7, 'yetti'],
    [15, "o'n besh"],
    [100, 'bir yuz'],
    [600_000, 'olti yuz ming'],
    [1_500_000, 'bir million besh yuz ming'],
    [6_000_000, 'olti million'],
    [12_345_678, "o'n ikki million uch yuz qirq besh ming olti yuz yetmish sakkiz"],
  ])('%d', (n, words) => expect(uzNumberToWords(n)).toBe(words));
});
