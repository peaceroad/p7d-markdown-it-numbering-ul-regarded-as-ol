// Each sample uses its own Markdown source and one or more plugin configurations.
const standard = { name: '既定', options: {} }
export const markers = [
  standard,
  { name: 'すべて span', options: { alwaysMarkerSpan: true } },
  { name: 'CSS カウンター', options: { useCounterStyle: true } }
]
const nested = [
  standard,
  { name: '外側の箇条書きを残す', options: { unremoveUlNest: true } }
]
const standalone = { name: 'parse', options: { descriptionList: true, descriptionListAttrs: 'parse' } }
const combined = { name: 'parse ＋ attrs', options: standalone.options, attrs: {} }
const delegated = [
  { name: 'delegate ＋ attrs', options: { descriptionList: true }, attrs: {} },
  { name: 'delegate ＋ ID のみ許可', options: { descriptionList: true }, attrs: { allowedAttributes: ['id'] } }
]
const attributes = [
  ...delegated, standalone,
  { name: 'false', options: { descriptionList: true, descriptionListAttrs: false } }
]

const descriptions = [
  { name: '記述リスト', options: { descriptionList: true } },
  { name: 'div で囲む', options: { descriptionListWithDiv: true } },
  standard
]
const brackets = { leftDelimiter: '[', rightDelimiter: ']' }
const words = { leftDelimiter: 'BEGIN', rightDelimiter: 'END' }

const sequences = [
  {
    title: '丸数字と入れ子',
    note: '親は②の次が④です。子リストは独立して 1 から始まります。',
    modes: markers,
    source: `- ① 原稿を準備する
  1. 見出しを決める
  2. 本文を書く
- ② 図版を配置する
- ④ 校正する`
  },
  {
    title: '全角の丸括弧',
    note: '閉じ括弧の直後に本文を置けます。長い項目が折り返す位置も見比べてください。',
    modes: markers,
    source: `- （ア）本文に含める図や表の番号を確かめ、参照先と一致しているかを確認する
- （イ）見出しの表記を統一する`
  },
  {
    title: 'カナと読点',
    note: '既定の span はカナを表示します。「すべて span」にすると読点も含めて表示します。',
    modes: markers,
    source: `- ア、はじめに
- イ、本文
- ウ、まとめ`
  },
  {
    title: '英字とローマ数字',
    note: '最初のリストは j で英字と判定します。区切り線の下の i、v、x はローマ数字です。',
    modes: markers,
    source: `- i. 準備
- i. 再確認
- j. 実行

---

- i. 受付
- v. 中間報告
- x. 完了`
  },
  {
    title: '幅の広い漢数字',
    note: '十一から始めます。長い項目の先頭と、折り返した行の左端を見比べてください。',
    modes: markers,
    source: `- （十一）原稿を確認してから、番号の付いた図表への参照と見出しの表記を見直します。
- （十二）校正を依頼します。`
  },
  {
    title: 'キーキャップの異体字',
    note: '上は数字と囲み記号の組み合わせ、下は絵文字表示を指定した形です。見た目はフォントによって異なります。',
    modes: markers,
    source: `- 1⃣ 受付
- 2⃣ 集合

---

- 1️⃣ 受付
- 2️⃣ 集合`
  },
  {
    title: '子リストから親に戻った後の属性',
    note: '親の項目に戻ってから開始番号を指定すると、親は⑧、⑨、子は①になります。「ID のみ許可」に切り替えると、親に steps だけが残ります。',
    modes: [
      { name: '既定 ＋ attrs', options: {}, attrs: {} },
      { name: 'ID のみ許可', options: {}, attrs: { allowedAttributes: ['id'] } }
    ],
    source: `- ① 原稿を用意する
  - ① 章立てを確認する
- ② 校正を依頼する
{#steps start=8}`
  },
  {
    title: '番号の属性と表示',
    note: '上のリストでは role="list" を指定した親に数字、子に丸数字が付きます。下のリストは START と REVERSED で⑧から降順になり、VALUE で⑤に飛びます。クラスだけを許可した設定とも見比べてください。',
    modes: [
      { name: '既定 ＋ attrs', options: {}, attrs: {} },
      { name: 'すべて span ＋ attrs', options: { alwaysMarkerSpan: true }, attrs: {} },
      { name: 'クラスのみ許可', options: {}, attrs: { allowedAttributes: ['class'] } }
    ],
    source: `1. 初校
   - ① 本文
   - ② 図版
2. 再校

{role=list}

---

- ① 受付
- ② 確認 {VALUE=5}
- ③ 完了
{START=8 REVERSED}`
  },
  {
    title: '大きな番号',
    note: '上はブラウザーで扱える最大の開始番号です。下は上限を超えるため、数字を本文に残します。',
    modes: markers,
    source: `- 2147483647. 上限

---

- 2147483648. 上限の次
- 2147483649. その次`
  }
]

const nesting = [
  {
    title: '番号付きリストの短縮表記',
    note: '各項目の先頭に「- 1.」のように番号があると、外側の箇条書きをまとめられます。補足は最初の項目に残ります。',
    modes: nested,
    source: `- 1. 親

     補足
- 2. 次`
  },
  {
    title: '子リストと空行',
    note: '子の区切りが「.」から「)」に変わると、二つのリストの間に空行ができます。HTML で親と次の段落も確認できます。',
    modes: nested,
    source: `- 1. 親
     - 1. 子甲

     - 1) 子乙
- 2. 次`
  },
  {
    title: '外側の箇条書き',
    note: '二つの「-」は別の階層です。外側の ul を保ち、内側だけを番号付きにします。',
    modes: markers,
    source: `- - ① 親
  - ① 子甲
  - ② 子乙
- - ⑤ 次`
  },
  {
    title: '2 から始まる子リスト',
    note: '補正は既定でオフです。有効にすると、この例では段落の途中から 2 と 3 が子リストになります。',
    modes: [standard, { name: '補正する', options: { enableLiteralNumberingFix: true } }],
    source: `- 親
    2. 子甲
    3. 子乙
- 次`
  },
  {
    title: '二重の箇条書きと開始番号',
    note: '二重の「-」の内側だけをまとめます。二つ目の子リストは 5 から始まります。',
    modes: nested,
    source: `- - 1. 章の構成
  - 2. 本文
- - 5. 付録`
  },
  {
    title: '三階層と複数の段落',
    note: '親の補足の前に空行があります。親の両項目は p で囲まれ、カナと英字の子リストでは段落が省略されます。',
    modes: markers,
    source: `- ① 原稿を準備する

  まず資料をそろえます。

  - （ア）出典を確認する
    - a. 書名と著者名を調べる
    - b. 引用箇所とページ番号を照合する
  - （イ）図版の使用許諾を得る
- ② 原稿を提出する`
  },
  {
    title: '引用・箇条書き・空の項目',
    note: '「すべて span」で親の番号の位置を確認できます。引用や子リストの中には入りません。4 番目は空の項目です。',
    modes: markers,
    source: `- 1. > 見積もりを確認してください。
- 2. - 本文
     - 索引
- 3. ### 組版
- 4.
- 5. 納品`
  },
  {
    title: '親と子の番号の振り直し',
    note: '親は③から始まり、途中で②に戻ります。子の 1 の繰り返しは連番になります。HTML の start と value も確認できます。',
    modes: markers,
    source: `- ③ 初校
  1. 本文
  1. 図表
- ⑤ 再校
  1. 本文
  3. 索引
- ② 差し戻し`
  },
  {
    title: '下線式見出しと空行',
    note: '上の「次の項目」には p が付きません。下は見出しの下線と次の項目の間に空行があるので、p が付きます。',
    modes: nested,
    source: `- 1. 下書き
     ---
- 2. 次の項目

---

- 1. 下書き
     ---

- 2. 次の項目`
  },
  {
    title: '子の区切り文字と親の段落',
    note: '上は子が一つのリストにまとまります。下は「.」と「)」で二つのリストに分かれ、その間の空行で親の両項目に p が付きます。',
    modes: nested,
    source: `1. 原稿
   - 1. 本文

   - 2. 図版
2. 索引

---

1. 原稿
   - 1. 本文

   - 2) 図版
2. 索引`
  },
  {
    title: '番号だけの行と項目の ID',
    note: '最初の li に ID が付きます。CSS カウンターでは番号を表示するための空の p が残らず、「提出書類」が最初の段落になります。',
    modes: [
      { name: 'CSS カウンター ＋ attrs', options: { useCounterStyle: true }, attrs: {} },
      { name: '既定 ＋ attrs', options: {}, attrs: {} },
      { name: 'CSS カウンター ＋ クラスのみ許可', options: { useCounterStyle: true }, attrs: { allowedAttributes: ['class'] } }
    ],
    source: `- ① {#forms}

  提出書類
- ② 送付先`
  }
]

const terms = [
  {
    title: '記述リスト',
    note: '用語の後に明示的な改行または空行があると、用語と説明の組に変換できます。',
    modes: descriptions,
    source: `- **見出し**\\
  章や節の名前です。
- **本文**

  伝えたい内容を書きます。`
  },
  {
    title: '記述リストの属性',
    note: '「delegate ＋ ID のみ許可」では、dl に id="index" が残り、term と glossary のクラスは付きません。「parse」では、箇条書きプラグインが単独で属性を読み取ります。',
    modes: attributes,
    source: `- **索引** {.term}\\
  用語を探すための一覧です。
  {.glossary #index}`
  },
  {
    title: '説明の中の番号付きリスト',
    note: '丸数字の項目の中に用語と説明があります。「本文」の説明にはカナと数字の二階層が入ります。',
    modes: [
      ...descriptions,
      { name: '記述リスト ＋ すべて span', options: { descriptionList: true, alwaysMarkerSpan: true } },
      { name: '記述リスト ＋ CSS カウンター', options: { descriptionList: true, useCounterStyle: true } }
    ],
    source: `- ① 原稿を作る
  - **見出し**\\
    章の内容を短くまとめます。
  - **本文**

    - （ア）構成を決める
    - （イ）下書きを書く
      1. 例を挙げる
      2. 結論を示す
- ② 原稿を読み返す`
  },
  {
    title: '用語の強調と複数のブロック',
    note: '用語の中の強調やコードを残します。最初の説明は段落、引用、表を含み、次の説明はコードブロックから始まります。',
    modes: descriptions,
    source: `- **入稿と *校正***\\
  原稿を送ります。

  > ファイル名に版を含めてください。

  | 版 | 担当 |
  | --- | --- |
  | 初稿 | 編集部 |
  | 再稿 | 著者 |
- **出力先 \`dist\`**

  ~~~txt
  dist/book.pdf
  ~~~`
  },
  {
    title: '親と子の用語・属性',
    note: '用語の属性は dt に付きます。子と同じ字下げの二つの属性段落は子の dl に付きます。字下げを戻すと親の dl に付きます。',
    modes: attributes,
    source: `- **原稿** {.term}\\
  編集する文章です。

  - **初稿** {#draft}\\
    最初の原稿です。
  - **再稿**\\
    指摘を反映します。

  {.versions}

  {#stages}
- **図版** {#figures}\\
  本文に添える図や写真です。

{.glossary #book}`
  },
  {
    title: '子リストの後に続く本文',
    note: '「{名前} を使います。」は説明の一部です。委譲すると local はこの段落の ID になり、group は記述リストのクラスになります。',
    modes: [...delegated, standalone],
    source: `- **差し込み印**

  - ① 入力例
  - ② 出力例

  {名前} を使います。 {#local}
  {.group}`
  },
  {
    title: '英字の区切りと空の説明',
    note: 'BEGIN と END で囲んだ属性を用語、段落、記述リストに分けて付けます。下の項目には属性しかないため、箇条書きのまま残ります。',
    modes: [
      { name: '英字で委譲', options: { descriptionList: true }, attrs: words },
      { name: 'ID のみ許可', options: { descriptionList: true }, attrs: { ...words, allowedAttributes: ['id'] } }
    ],
    source: `- **用語** BEGIN.termEND\\
  説明です。 BEGIN#localEND
  BEGIN.groupEND

---

- **未記入**\\
  BEGIN.onlyEND`
  },
  {
    title: '角括弧と連続する属性行',
    note: '属性の区切りを角括弧にします。子の ID は child です。親の二つのクラスと ID はインデントを戻して指定します。',
    modes: [
      { name: '角括弧で委譲', options: { descriptionList: true }, attrs: brackets },
      { name: 'ID のみ許可', options: { descriptionList: true }, attrs: { ...brackets, allowedAttributes: ['id'] } },
      { name: 'div で囲む', options: { descriptionListWithDiv: true, descriptionListDivClass: 'entry' }, attrs: brackets }
    ],
    source: `- **原稿**

  - **初稿**\\
    最初の原稿です。

  [#child]

[.book]
[.terms]

[#group]`
  },
  {
    title: '親を箇条書きのまま残す',
    note: '親には同じ行に説明がある項目が混じるため、全体が ul のまま残ります。条件を満たす子だけが dl になります。',
    modes: descriptions,
    source: `- **原稿**\\
  編集の対象です。

  - **初稿**\\
    最初の原稿です。
  - **再稿**\\
    手直しをした原稿です。
- **図版** 本文に添えます。`
  },
  {
    title: '用語に含まれる波括弧',
    note: '太字の内側の「{名前}」「{日付}」は用語として残ります。閉じる ** の外に書いた #date は二つ目の dt の ID です。',
    modes: [...delegated, standalone, combined],
    source: `- **{名前}**\\
  宛名に差し込む文字列です。
- **{日付}** {#date}\\
  発送日を指定します。`
  },
  {
    title: '子の箇条書きに続く属性段落',
    note: '空行を挟んでも、同じ字下げのクラスと ID は子の ul と ol に付きます。字下げを戻した #guide は親の dl に付きます。',
    modes: [...delegated, standalone, combined],
    source: `- **材料**

  - 紙
  - インク

  {.supplies}

  {#materials}
- **手順**

  - ① 印刷する
  - ② 製本する

  {.steps}

  {#process}

{#guide}`
  }
]

const boundaries = [
  {
    title: '三階層の箇条書きと段落の戻り先',
    note: '孫の三段落に続く「子の補足」「親の補足」が、字下げを戻したそれぞれの li に収まります。',
    modes: [standard, { name: '記述リストと番号補正を有効化', options: { descriptionList: true, enableLiteralNumberingFix: true } }],
    source: `- 親
  - 子
    - 孫

      孫の第2段落

      孫の第3段落
    - 別の孫

    子の補足
  - 別の子

  親の補足
- 別の親`
  },
  {
    title: '空の引用と空行',
    note: '上の引用は「>」が2行続きます。下は引用の後に空行があるため、最初の項目と次の項目の本文に p が付きます。',
    modes: nested,
    source: `- 1. 引用を置く
     >
     >
- 2. 次の項目

---

- 1. 引用を置く
     >

- 2. 次の項目`
  },
  {
    title: '引用内で2と3から始まる入れ子',
    note: '「補正する」を選ぶと、引用の中で子が2、孫が3から始まり、「製本」は子の階層に戻ります。既定では親の段落が続きます。',
    modes: [standard, { name: '補正する', options: { enableLiteralNumberingFix: true } }],
    source: `> - 作業工程
>   2. 印刷
>      3. 試し刷り
>      4. 本刷り
>   3. 製本
> - 発送`
  },
  {
    title: '同じ用語やリストに付けた複数の属性',
    note: '同じ要素の ID は許可された最後の値を使い、クラスは重複を除きます。値を制限した設定では、先に書いた draft と notes が残ります。',
    modes: [
      delegated[0],
      { name: 'draft と notes のみ許可', options: { descriptionList: true }, attrs: { allowedAttributeValues: ['draft', 'notes'] } },
      standalone
    ],
    source: `- **原稿** {#draft .term .term ID=final}\\
  印刷に使う原稿です。
  {.glossary #notes}

{.glossary .print #guide}`
  },
  {
    title: '三階層の記述リストと属性',
    note: '用語とリストに別々の ID が付きます。孫の後に続く説明と、子の補足がどの dd に含まれるかも確認できます。',
    modes: [...delegated, standalone, { name: 'div で囲む', options: { descriptionListWithDiv: true }, attrs: {} }],
    source: `- **出版** {#publish}

  - **制作** {#produce}

    - **校正** {#proof}\\
      誤字や表記を確認します。

    {.work}

    {#tasks}

    制作には組版も含まれます。

  {#stages}

  出版には販売の準備も必要です。

{#overview}`
  },
  {
    title: '本文末と次の行に書いた属性',
    note: '「parse ＋ attrs」では、最初の段落のクラスは first second、ID は two です。最後の行の glossary は dl に付きます。parse 単独では本文末の属性が文字として残ります。',
    modes: [combined, delegated[0], standalone],
    source: `- **校正**\\
  誤字を確認します。 {.first #one}
  {.second #two}

  表記の揺れも調べます。 {.local}
  {.glossary}`
  },
  {
    title: '見出しの後の段落と注記',
    note: '見出しの直後に空行がなくても、「補足」から段落が始まります。「注記」も同じ段落に続くため、「補足」の後の属性指定は本文に残ります。「注記」の em には class="note" が付きます。',
    modes: [delegated[0], combined, { name: 'div で囲む', options: { descriptionListWithDiv: true }, attrs: {} }],
    source: `- **入稿**\\
  原稿を印刷所に渡します。
  ## 仕様
  補足 {#draft ID=review #final .detail .detail}
  *注記*{.note}`
  },
  {
    title: '説明の先頭が属性だけの段落',
    note: '上の二例は、明示改行でも空行でも、最初の説明段落が属性だけなので ul のままです。下の例は用語の行にクラスを書き、次の行から本文を始めています。',
    modes: [delegated[0], standalone, combined],
    source: `- **初稿**\\
  {.draft}

  内容を確認します。

---

- **再稿**

  {.revision}

  修正箇所を確認します。

---

- **最終稿** {.final}\\
  印刷に回します。`
  },
  {
    title: '開始番号と項目番号の上書き',
    note: '上では START と VALUE で③、⑤を⑧、⑨に変えます。下では最後の start が有効になり④、⑤と進みます。小文字だけ許可した場合は上の番号が③、⑤に戻ります。',
    modes: [
      { name: 'attrs', options: {}, attrs: {} },
      { name: '小文字のみ許可', options: {}, attrs: { allowedAttributes: ['start', 'value'] } },
      { name: 'CSS カウンター', options: { useCounterStyle: true }, attrs: {} }
    ],
    source: `- ③ 下書き
- ⑤ 清書 {VALUE=9}

{START=8}

---

- ③ 印刷
- ④ 製本

{START=8 start=4}`
  }
]

export default {
  '番号と記号': sequences,
  '入れ子の箇条書き': nesting,
  '記述リスト': terms,
  '境界条件': boundaries
}
