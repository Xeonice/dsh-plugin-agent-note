/** Characters as they are written, in place of those that a PDF has for them. */

/** What Unicode says these radicals are, for the ones that are also written by themselves. `normalize` leaves them as they are. */
const RADICALS = new Map('88刀 8A卜 8C小 8D小 97心 9C日 9D月 9F母 A0民 A7牛 A9王 AB目 AC示 B6羊 BC肉 C1虎 C4西 C5见 C6角 C9贝 CB车 D1長 D3长 D4门 D7雨 D8青 D9韦 DA页 DB风 DC飞 DD食 E2马 E3骨 E4鬼 E5鱼 E6鸟 E7卤 E8麦 E9黄 EA黾 EB斉 EC齐 ED歯 EE齿 EF竜 F0龙 F1龜 F2亀 F3龟'
  .split(' ').map(pair => [String.fromCharCode(Number(`0x2E${pair.slice(0, 2)}`)), pair.slice(2)]))

/**
 * Letters that are drawn as one, and characters that only look like the ones people write. Nobody would find the words
 * in the file by these. What is written on purpose stays, as in ① and 10².
 */
export function asWritten(text: string): string {
  return text.replace(/[\u2E80-\u2EFF\u2F00-\u2FDF\uF900-\uFAFF\uFB00-\uFB06]/g, char => RADICALS.get(char) ?? char.normalize('NFKC'))
}
