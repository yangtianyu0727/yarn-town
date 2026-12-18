/**
 * 像素图案库
 *
 * 一个图案就是这一关的「图纸」：每个字母代表一种毛线色，'.' 表示留白（不缝）。
 * 球池由图案反推 —— 图案里有多少个某色方块，下面的球堆里就有多少个该色线球，
 * 所以「把图案缝满」和「把线球清空」是同一件事。
 *
 * 字符表：
 *   r = 朱红   y = 明黄   g = 草绿   b = 晴蓝   p = 桃粉
 *   o = 焦糖   k = 墨黑   v = 亮紫   t = 青绿   w = 奶白
 *
 * 难度就是「这一幅用了几种颜色」：4 色的小树最轻松，8 色的热气球最磨人。
 * 所以数组顺序 = 关卡顺序，颜色从少到多。
 *
 * v3.0：图案从 5 张扩到 10 张，色板从 6 色扩到 10 色。
 * v3.1：**十张全部重画**。上一版只有后五张用了新颜色，前五张（树/花/猫/茶杯/小屋）
 *       还是只有 2–3 种老色，玩家头几关看到的依旧是「那一片绿和棕」——
 *       光加色板不加图案，等于没加。现在每张至少 4 色，且每一张都掺了新色，
 *       主体也不再是一整块同色：眼睛、腮红、果子、花纹都用对比色点出来。
 */

/**
 * 一幅图的定义。
 *
 * `rows` 是 14 条等长字符串，第 0 行是**图案顶部**，最后一行是底部。
 * 空白用 '.' 填满（不能省、不能短），因为生成关卡时按列往下扫，
 * 行长短不一会让某一列少一块、整幅图的缠绕量就对不平。
 */
export interface PatternDef {
  id: string
  name: string
  /** 14 行 × 14 列 */
  rows: readonly string[]
}

/**
 * 图案是 14×14。
 *
 * 这个数字是被**底下的列**卡死的：14 列意味着 14 摞方块，而球堆是 6×3=18 摞，
 * 玩家一眼能把「还有哪几列能吸」看全。再大（16×16）小屏幕上每格不到 14px，
 * 同色方块就糊成一片；再小（12×12）图案撑不满 420px 的画框，显得空。
 */
export const PATTERN_SIZE = 14

/**
 * 字符 → 色板下标。必须与 `design.ts` 的 `YARN_COLORS` **逐位对齐**：
 * r=0 朱红 … w=9 奶白。色板只能往后追加，这里跟着加字符，
 * 一旦在中间插一种颜色，老存档里记着的下标会整体错位。
 */
export const CHAR_TO_COLOR: Record<string, number> = {
  r: 0,
  y: 1,
  g: 2,
  b: 3,
  p: 4,
  o: 5,
  k: 6,
  v: 7,
  t: 8,
  w: 9,
}

/**
 * 十张图案，数组顺序就是关卡顺序，用色数单调不降（5→5→5→6→6→6→6→7→7→8）。
 *
 * 画这些字符画有三条硬经验，改图前务必遵守：
 * 1. **单格对称会变成脸**。两只果子左右各摆一格、中间隔着同样宽的空白，
 *    渲染出来第一眼读作「两只眼睛」。果子要成簇、位置错开。
 * 2. **同一种颜色不能超过画面一半**，否则整张图看起来只有一种颜色，
 *    玩家会觉得「这关就一个色」。主体色控制在 45% 以内，用对比色点眼睛/花纹。
 * 3. **散点像病斑**。黄叶如果一格一格洒在树冠上，像虫害；要连成一片才像晒黄的叶子。
 *
 * 改完必须跑 `node scripts/pattern-preview.mjs` 渲成图，用眼睛过一遍。
 */
export const PATTERNS: PatternDef[] = [
  {
    id: 'tree',
    name: '一棵树',
    // 5 色：草绿树冠、明黄秋叶、朱红果子、焦糖树干、青绿草地
    // 黄叶只占树冠右侧一小撮（像被太阳晒黄的那一片），散点会像病斑
    rows: [
      '..............',
      '.....gggg.....',
      '...ggggggy....',
      '..ggggggyyy...',
      '.gggggggyyyg..',
      '.gggrggggrggg.',
      'ggggggggyggggg',
      '.gggggrgggggg.',
      '..gggggggggg..',
      '...gggggggg...',
      '.....oooo.....',
      '.....oooo.....',
      '..tttttttttt..',
      '...tttttttt...',
    ],
  },
  {
    id: 'flower',
    name: '一枝花',
    // 5 色：亮紫外圈、桃粉花瓣、明黄花心、草绿叶、焦糖花盆
    rows: [
      '..............',
      '....vvvvvv....',
      '..vvppppppvv..',
      '.vppppppppppv.',
      '.vpppyyyypppv.',
      '.vpppyyyypppv.',
      '.vppppppppppv.',
      '..vvppppppvv..',
      '....vvvvvv....',
      '......gg......',
      '.....gggg.....',
      '...oooooooo...',
      '....oooooo....',
      '.....oooo.....',
    ],
  },
  {
    id: 'cup',
    name: '一杯茶',
    // 5 色：晴蓝热气、奶白杯身、朱红心、焦糖托盘、草绿桌布
    rows: [
      '..............',
      '....bb..bb....',
      '....bb..bb....',
      '....bb..bb....',
      '..wwwwwwwwww..',
      '..wwrrwwrrww..',
      '..wwrrrrrrww..',
      '..wwwrrrrwww..',
      '..wwwwwwwwww..',
      '...wwwwwwww...',
      '....wwwwww....',
      '..oooooooooo..',
      '...gggggggg...',
      '..............',
    ],
  },
  {
    id: 'cat',
    name: '一只猫',
    // 6 色：焦糖身子、奶白眼睛、墨黑眼珠、桃粉鼻子、晴蓝项圈、明黄铃铛
    rows: [
      '..............',
      '..o........o..',
      '..oo......oo..',
      '..ooo....ooo..',
      '..oooooooooo..',
      '..owkooookwo..',
      '..oooooooooo..',
      '..ooooppoooo..',
      '..oooooooooo..',
      '..obbbbbbbbo..',
      '....ooyyoo....',
      '...oooooooo...',
      '..oo......oo..',
      '..............',
    ],
  },
  {
    id: 'house',
    name: '一间小屋',
    // 6 色：朱红屋顶、明黄墙、墨黑窗、焦糖门、草绿草坪、奶白炊烟
    rows: [
      '........ww....',
      '.......ww.....',
      '.....rrrr.....',
      '....rrrrrr....',
      '...rrrrrrrr...',
      '..rrrrrrrrrr..',
      '.rrrrrrrrrrrr.',
      '.yyyyyyyyyyyy.',
      '.yykkyyyykkyy.',
      '.yykkyyyykkyy.',
      '.yyyyyyyyyyyy.',
      '.yyyyooooyyyy.',
      '.yyyyooooyyyy.',
      '.gggggggggggg.',
    ],
  },
  {
    id: 'fox',
    name: '小狐狸',
    // 6 色：焦糖狐身、奶白脸颊、墨黑眼睛、桃粉耳窝、明黄围巾、草绿草地
    rows: [
      '..............',
      '..o........o..',
      '..oo......oo..',
      '..opo....opo..',
      '..oooooooooo..',
      '..oooooooooo..',
      '..owwoooowwo..',
      '..owkooookwo..',
      '..owwoooowwo..',
      '..oooowwoooo..',
      '..oooooooooo..',
      '..yyyyyyyyyy..',
      '..gggggggggg..',
      '..............',
    ],
  },
  {
    id: 'mushroom',
    name: '蘑菇',
    // 6 色：朱红伞盖、奶白斑点、焦糖菌柄、墨黑眼睛、草绿草地、青绿苔藓
    rows: [
      '..............',
      '....rrrrrr....',
      '..rrwwrrwwrr..',
      '.rwwrrwwrrwwr.',
      '.rrwwrrrrwwrr.',
      '..rrrrrrrrrr..',
      '...rrrrrrrr...',
      '....oooooo....',
      '....okooko....',
      '....oooooo....',
      '....oooooo....',
      '...gggggggg...',
      '..gttggggttg..',
      '..............',
    ],
  },
  {
    id: 'owl',
    name: '猫头鹰',
    // 7 色：焦糖身子、奶白脸盘、墨黑眼珠、明黄喙、桃粉眉、朱红肚皮、青绿树枝
    rows: [
      '....oo..oo....',
      '...ooo..ooo...',
      '..oooooooooo..',
      '..oooooooooo..',
      '..oopwwwwpoo..',
      '..oowkwwkwoo..',
      '..oowwyywwoo..',
      '..oowwwwwwoo..',
      '..orrrrrrrro..',
      '..orrrrrrrro..',
      '...oooooooo...',
      '...oo....oo...',
      '..tttttttttt..',
      '..............',
    ],
  },
  {
    id: 'bird',
    name: '小鸟',
    // 7 色：晴蓝身、奶白肚、墨黑眼、明黄喙、青绿翅膀、焦糖树枝、桃粉花
    rows: [
      '..............',
      '.....bbbb.....',
      '....bbbbbb....',
      '...bkbbbbbb...',
      '..yybbbbbbbb..',
      '..bbbbbbbbbb..',
      '..bttbbbbbbb..',
      '..btttbbwwww..',
      '..btttbbwww...',
      '...bbbwwwww...',
      '....bbbwww....',
      '......oo......',
      '..ooopoopooo..',
      '..oooooooooo..',
    ],
  },
  {
    id: 'balloon',
    name: '热气球',
    // 8 色：朱红/明黄/草绿/青绿/晴蓝/桃粉/亮紫七道竖拼 + 焦糖吊篮，全库最花的一幅
    rows: [
      '.....rrrr.....',
      '...rryyggrr...',
      '..rryyggttrr..',
      '.rryyggttbbpv.',
      '.rryyggttbbpv.',
      '.rryyggttbbpv.',
      '.rryyggttbbpv.',
      '..rryyggttbb..',
      '...rryyggrr...',
      '....rryyrr....',
      '.....rrrr.....',
      '.....o..o.....',
      '....oooooo....',
      '....oooooo....',
    ],
  },
]

/**
 * 按关卡号取图案，十张用完从头循环。
 *
 * 循环而不是「十关之后没得玩」：关卡号一直往上走（通关数 = level - 1），
 * 但图案只有十张，所以第 11 关重回「一棵树」，球池重新按图生成，
 * 只是累计通关数继续涨、房子继续解锁。
 */
export function patternFor(level: number): PatternDef {
  const i = (level - 1) % PATTERNS.length
  return PATTERNS[i] ?? PATTERNS[0]!
}
