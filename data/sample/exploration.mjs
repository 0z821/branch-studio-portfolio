// 《落槌之前》V1 预展夜。片段都从后门车旁接起，面馆接回说出父亲身份前的选择。
const openings = [
  {
    title: "半只燕子",
    tag: "燕尾",
    scope: "轻度",
    kind: "悬疑",
    choice: "在他手心画半只燕子",
    pitch: "我只描了一边翅膀，星野却知道燕子的尾巴一长一短。",
    cost: "他看出了我认得画框上的记号。",
    hook: "他在哪儿见过另一半？",
    reason: "让星野先说出燕尾的长短。我只透露了一半，他却比我预想的多知道一点。",
    assumption: "陆星野认得相似的燕尾，尚不知道刻痕是谁留下的。",
    text: `我：“画框背面刻了个东西。手借我。”
△ 我在他掌心画了半只燕子。
△ 刚描完一边翅膀，他的手指忽然收拢。
陆星野：“尾巴是不是左边短一点？”
△ 我的指尖还扣在他手里。
我：“星野，我还没画到尾巴。”`,
    echo: "他在面馆摊开手，等我补完那半只燕子。",
    reply: `△ 陆星野把左手摊在桌上。
△ 掌心多了半只蓝墨水画的燕子，左边的尾羽短了一截。
陆星野：“昨晚那半，我记不太清了。能再画一遍吗？”`,
  },
  {
    title: "今晚不做记者",
    tag: "记者证",
    scope: "中度",
    kind: "暧昧",
    choice: "亲手摘下他的记者证",
    pitch: "星野低头让我摘证。挂绳缠住了头发，越急越解不开，他却说不急。",
    cost: "他知道了我想见的是他。明天谈采访时，谁还能装作没事？",
    hook: "证还给他以后，有些话还算数吗？",
    assumption: "陆星野愿意把记者证暂时交给知夏，采访仍要继续。",
    text: `我：“那……能不能让记者先下班？”
△ 陆星野摘了头盔，低下头，把记者证的蓝绳递到我手里。
陆星野：“批准。劳驾你亲自摘。”
△ 绳子缠住一小绺头发。
△ 我凑近去解，他突然不说话了。
我：“扯疼了？”
陆星野：“没。夏夏，你可以再慢一点。”
△ 我把证收进口袋。
耳朵好烫。`,
    echo: "他伸手来接记者证，却把我的手也轻轻合上。",
    reply: `△ 我把记者证递过去。
△ 他没接，拢着我的指尖，把证推回我掌心。
陆星野：“先别还。下个问题，还是你老邻居问的。”`,
  },
  {
    title: "重返拍卖行",
    tag: "签名",
    scope: "大胆",
    kind: "调查",
    choice: "折回去查闭馆登记",
    pitch: "我折回门房，登记本上已经有我的签名。十分钟前，我还在后门等星野。",
    cost: "为了留下两份笔迹，我得实名登记这次违规折返。",
    hook: "是谁用我的名字进了展厅？",
    assumption: "闭馆登记上有一笔冒用知夏姓名的记录。",
    text: `△ 眼看值班员就要收起登记本，我跳下车，跑回拍卖行。
我：“师傅，我想回展厅看一眼。”
值班员：“沈助理，又回去？刚签过啊。”
△ 十分钟前，进门一栏签着我的名字，最后一捺拖得老长。
我从不这么写。
△ 我在下一格签下自己的名字，没进展厅就跑回了摩托车旁。
陆星野：“夏夏，慢点。谁在追你？”`,
    echo: "星野带来第二份签名，连拖长的最后一捺都一样。",
    reply: `△ 陆星野调出一张照片，预展签名墙上也有我的名字。
拖得老长的最后一捺。
我：“我从员工通道进出。没签过这面墙。”`,
  },
  {
    title: "敲两下就停",
    tag: "暗号",
    scope: "轻度",
    kind: "默契",
    choice: "试试他还记不记得暗号",
    pitch: "我在他肩上敲了两下。小时候隔着墙不敢说的话，他到今天还听得懂。",
    cost: "哪怕一句话都不说，他也知道我在害怕。",
    hook: "如果第三下是“陪我”，谁会先敲？",
    reason: "同样敲三下，昨晚是他陪我，今天换他求我留下。",
    assumption: "两人小时候用敲墙的次数传话。",
    text: `△ 我在他肩上敲了两下，像小时候隔着薄薄一堵墙。
陆星野：“两下。好，停。不问了。”
我：“还记得三下呢？”
△ 他用指节轻轻敲了三下后视镜，镜子里正好照着我。
陆星野：“陪你。这个最熟。”`,
    echo: "他敲了三下桌子，把陪我的约定倒过来用。",
    reply: `△ 陆星野在桌沿上敲了三下。
我：“这回换我陪你？”
陆星野：“嗯。有个问题，我一个人不太敢问。”`,
  },
  {
    title: "合照还缺一个人",
    tag: "合照",
    scope: "中度",
    kind: "心动",
    choice: "借他的手机拍张合照",
    pitch: "我想留一张今晚的合照，才发现他的锁屏是我们小时候的半张照片。",
    cost: "得承认照片的另一半还夹在我的钱包里。",
    hook: "他换了几部手机，怎么一直没换这张照片？",
    assumption: "两个旧邻居各留着半张童年合照。",
    text: `我：“星野，用你手机拍一张吧。咱俩好久没合照了。”
△ 屏幕亮起来。
△ 梧桐树下，穿校服的我笑得缺了一颗牙。
△ 右边只剩一截袖子。
我：“你把自己裁了？”
陆星野：“也没别的办法。有人搬家那天，把我那一半抢走了。”
△ 我摸了摸钱包。
照片还在。`,
    echo: "我把钱包里的半张照片靠在他手机旁，两人终于挤进同一张相片。",
    reply: `△ 我把半张旧照片贴上他的屏幕。
△ 树下，两个缺门牙的小孩又坐到了一起。
陆星野：“夏夏，搬走那天你说，拼上了就告诉我。还算数吗？”`,
  },
  {
    title: "请留下工号",
    tag: "工号",
    scope: "大胆",
    kind: "交锋",
    choice: "实名要求复查画框",
    pitch: "我当着星野的面拨通值班室，要求复查画框。电话那头先问我敢不敢留工号。",
    cost: "明早整组人都知道是谁拦下了压轴拍品的装箱。",
    hook: "工单上明明留了我的号码，谁能替我撤回？",
    assumption: "鉴定助理可以提交复查工单，有人能撤回这张工单。",
    text: `△ 我按下工牌背面的值班电话。
我：“《雾港》先别装箱。画框需要复查。”
值班员：“要耽误一组人加班的。你留个工号？”
△ 我报完最后一位数，手心都湿了。
陆星野：“工单号我记了。你刚才说得特别稳，真的。”`,
    echo: "星野让我核对工单号。系统却显示我自己撤回了申请。",
    reply: `△ 星野在纸巾上写了一串数。
△ 我按着号码翻到工单，申请人和撤回人都是我。
我：“昨晚打完电话，我没再碰过这张单子。”`,
  },
];

const turns = [
  {
    title: "借一只手",
    tag: "指缝",
    scope: "轻度",
    kind: "试探",
    choice: "把攥疼的手交给他",
    pitch: "他让我换个东西攥，递过来的却是自己的手。",
    cost: "一松手，他就会看见我掌心掐出的月牙。",
    hook: "谁先松手，谁就得开口。",
    reason: "昨晚他伸手是为了哄我，到了面馆，他却比我握得还紧。",
    assumption: "陆星野能从知夏握拳的动作看出她在硬撑。",
    text: `△ 指甲又陷进掌心。
△ 陆星野朝我伸出一只手。
陆星野：“要不，换个东西攥？”
我：“你不嫌疼？”
陆星野：“嫌。所以咱俩商量一下，能不能十指相扣？”
△ 我笑了，手就这么被他牵住了。`,
    echo: "面馆里，他又把手递了过来。这次先攥紧的人是他。",
    reply: `△ 桌下，他又朝我伸出手。
△ 我刚碰到他指尖，就被一把握住。
我：“今天换你紧张？”
陆星野：“嗯。怕你松手。”`,
  },
  {
    title: "交换秘密",
    tag: "秘密",
    scope: "中度",
    kind: "双向试探",
    choice: "和他交换一个秘密",
    pitch: "我念出求救消息删掉的头一句。他把自己的草稿也翻给我看。",
    cost: "那句“我想见你”说出口，就没法再拿画当借口。",
    hook: "两条没发出去的消息，谁先写的？",
    assumption: "两人都曾把想见对方的话删掉或留在草稿里。",
    text: `我：“一个秘密换一个。今天发给你的第一句，我删了。”
陆星野：“我猜猜。‘星野，借我点钱’？”
我：“我想见你。”
△ 他摸了两次才摸到手机，翻出一条没发出去的消息。
陆星野（草稿）：“夏夏，假如周五不用采访，我还能去见你吗？”
我：“什么时候写的？”
陆星野：“你进衡庐的第一天。”`,
    echo: "他把那条草稿发了过来，隔着一碗面等我回信。",
    reply: `△ 手机震了一下。
陆星野（消息）：“夏夏，假如周五不用采访，我还能去见你吗？”
我：“坐这么近，还要发消息？”
陆星野：“想让你有机会删了重写。我等得起。”`,
  },
  {
    title: "赌一次头版",
    tag: "头版",
    scope: "大胆",
    kind: "共谋",
    choice: "请他为我留个头版的位置",
    pitch: "我只敢保证明天给他一个答复。他却当场打给编辑，拿自己的署名替我担保。",
    cost: "明晚拿不出足够的线索，他跟了半个月的选题就要换人。",
    hook: "他说信我时，知道自己拿什么下注吗？",
    assumption: "编辑同意等到周四傍晚，再决定由谁继续跟进报道。",
    text: `我：“要是有机会拦住这幅画，你能不能先留块版面？明晚给你答复。”
△ 陆星野拨通电话，我听见听筒里有人在问凭什么。
陆星野：“凭我名字。明晚没进展，这选题换人。”
△ 电话挂了，我盯着他看。
陆星野：“坏了。刚才应该开免提，难得这么帅一回。”`,
    echo: "编辑来电，他把铃声按掉，留给我最后一分钟。",
    reply: `△ 手机屏幕上跳出“主编”。
△ 陆星野按掉铃声，把手机扣回桌面。
陆星野：“还差一分钟才到我答应他的时间。夏夏，这分钟是你的。”`,
  },
  {
    title: "不许说没事",
    tag: "罚单",
    scope: "轻度",
    kind: "玩笑",
    choice: "和他定个请客的规矩",
    pitch: "今晚谁先说“没事”谁请客。星野一开口就认了输。",
    cost: "失去了最顺口的搪塞，下一句我得想好了再说。",
    hook: "他这么盼着我输，是不是还想约下一顿？",
    reason: "面馆那块本来就有的排骨，正好能让玩家想起昨晚欠下的约定。",
    assumption: "两人约好不再用“没事”搪塞对方。",
    text: `我：“从现在起，谁说‘没事’，谁请客。”
△ 我低头看见他虎口磨破了一块。
我：“你手怎么了？”
陆星野：“没事，刚才……”
△ 他闭上嘴，嘴角却翘得老高。
陆星野：“明天老地方？给你加排骨。”`,
    echo: "我差点说出“没事”，被他用一块排骨堵了回来。",
    reply: `我：“没……”
△ 他用筷子点点那块排骨。
陆星野：“考虑清楚啊，夏夏。再说一个字，就轮到你请下顿了。”`,
  },
  {
    title: "绕远一点",
    tag: "绕路",
    scope: "中度",
    kind: "心动",
    choice: "请他挑条最远的路",
    pitch: "我想多留他一会儿，他的导航里早就存了一条要过十八个红灯的路。",
    cost: "我得先承认，今晚舍不得这么快到家。",
    hook: "这条绕了半座城的路，他试过几次？",
    assumption: "陆星野还存着两人放学时常绕的那条路。",
    text: `我：“星野，今天能不能绕点路？”
△ 他点开导航，选了条存好的路线。
我：“十八个红灯？你还存着这条路？”
陆星野：“放学那会儿是十七个。”
我：“新装的那个在哪儿？”
陆星野：“你家楼下。”
△ 他侧过脸朝我笑。
陆星野：“装得挺是地方。”`,
    echo: "面馆外又亮起红灯，他说今天换他来提那个要求。",
    reply: `△ 路口的红灯亮了，陆星野看了眼倒计时。
陆星野：“夏夏，今天换我问。吃完面，能不能再绕点路？”`,
  },
  {
    title: "巷口的银头盔",
    tag: "倒影",
    scope: "大胆",
    kind: "追踪",
    choice: "回身拍下跟车的人",
    pitch: "我从后视镜里认出预展厅的客人，举起手机拍他。闪光灯亮了。",
    cost: "我拍下他的同时，也暴露了自己和星野在一起。",
    hook: "我们都没发动，他的车为什么先走了？",
    assumption: "预展的一名客人戴着头盔出现在后门，目的不明。",
    text: `△ 后视镜里，一顶银头盔停在巷口。
△ 面罩掀起来，露出一颗眉心痣。
刚才在展厅，他站在《雾港》前看了半个钟头。
△ 我按下快门，闪光灯把巷子照得雪亮。
陆星野：“夏夏，坐稳。”
△ 银头盔已经掉头开走了。`,
    echo: "放大照片才发现，他手里拿着的也是一张衡庐工牌。",
    reply: `△ 陆星野把昨晚的照片放大。
△ 银头盔手里攥着一张白底蓝边的卡，左上角印着衡庐的门楼。
陆星野：“这位客人，怎么也有张和你一样的员工证？”`,
  },
];

const postcard = {
  title: "交换的燕子",
  tag: "明信片",
  scope: "中度",
  kind: "暧昧悬疑",
  choice: "用半只燕子换他的秘密",
  pitch: "记者证留在我手里当抵押。我只画了半只燕子，他却说，七年前就见过另一半。",
  cost: "得先交出画框上的记号，而他知道的事，可能比我多了整整七年。",
  hook: "如果那张明信片原本是寄给我的，谁改了门牌？",
  assumption:
    "七年前陆星野收到过一张画着相似燕子的明信片。楼层可能被人改过，寄件人和原收件人都未知。",
  text: `我：“证押在我这儿。一个秘密换一个。”
△ 我摊开他的手，在掌心描了半只燕子。
我：“《雾港》的画框背面，刻着这个。”
陆星野：“尾巴……左边短一点？”
△ 我猛地抬头。
明明还没画到尾巴。
陆星野：“七年前我收到一张明信片。上头那只燕子，也缺这么一小截。”
我：“谁寄的？”
陆星野：“没署名。明天带给你。”
△ 他合拢手指，轻轻扣住了我的指尖。
陆星野：“夏夏，你怎么认得它？”
我：“说好一个换一个的。”
陆星野：“……行。那我再想一个秘密。”`,
  echo: "面馆里他带来旧明信片。地址上多出的一横，隔开了我家和他家。",
  reply: `△ 陆星野从相机包里取出一张明信片。
△ 七年前十一月的邮戳，正压在燕子的短尾上。
陆星野：“昨晚翻出来才发现。夏夏，你对着光看。”
△ 地址写着“三楼”。
△ 上面两横是褪了色的蓝，最底下那一横却是黑的。
三楼住的是陆星野。
二楼才是我家。`,
};

const clips = new Map([...openings, ...turns, postcard].map((clip) => [clip.title, clip]));
const [swallow, badge] = openings;
const exchange = turns[1];
const exchanged = [swallow, badge, exchange];

function card(parts, title) {
  const last = parts.at(-1);
  const { scope, kind, pitch, choice, cost, echo, hook } = last;
  return {
    title,
    scope,
    kind,
    choice,
    cost,
    echo,
    hook,
    pitch: parts.length === 1 ? pitch : parts.at(-2).pitch + pitch,
    assumptions: parts.map((clip) => clip.assumption),
    sample: parts.map((clip) => clip.title),
  };
}

function blend(parents, previous) {
  const [main, ...refs] = parents.map((idea) => idea.sample.map((key) => clips.get(key)));
  if (
    parents.length === 2 &&
    parents.some((p) => p.title === exchange.title) &&
    parents.some((p) => p.title === swallow.title)
  )
    return previous.includes(postcard.title)
      ? card([turns[0], postcard], "指缝里的燕子")
      : card([postcard], postcard.title);
  // 主案保留最后的代价和回响，每个参考案借一个不同的动作。
  let parts = [main.at(-1)];
  for (const ref of refs) {
    const clip = ref.findLast((part) => !parts.includes(part));
    if (clip) parts.unshift(clip);
  }
  const intro = main.find((part) => !parts.includes(part));
  if (intro && parts.length < 3) parts.unshift(intro);
  // 明信片这场已包含摘证、画燕子与交换秘密。再次融合只演一次。
  if (parts.includes(postcard)) parts = parts.filter((part) => !exchanged.includes(part));
  const title = () => parts.map((part) => part.tag).join("与");
  if (previous.includes(title())) {
    if (parts.length === 3) [parts[0], parts[1]] = [parts[1], parts[0]];
    else parts.unshift(turns.find((part) => !parts.includes(part) && part !== exchange));
  }
  return card(parts, title());
}

export function sampleIdeas({ parents = [], previous = [], request, deep }) {
  const prefix = request || deep ? "离线样例仅组合预写片段，不解读自由指令或执行深度推演。" : "";
  if (parents.length > 1) {
    const idea = blend(parents, previous);
    return {
      analysis:
        prefix +
        (previous.includes(idea.title) ? "这组离线融合片段已展示过。" : "") +
        `保留「${parents[0].title}」的选择，把参考案的线索放进同一个夜晚。`,
      ideas: [idea],
      recommendation:
        idea.title === postcard.title
          ? "让玩家亲手画到一半就被打断。把地址的破绽留到面馆，再决定要不要告诉星野这是谁的记号。"
          : "先试玩「" + idea.title + "」，看面馆里他的反应，会不会改变你对昨晚的选择。",
    };
  }
  const base = parents[0]?.sample.slice(-2).map((key) => clips.get(key)) ?? [];
  const used = base.includes(postcard) ? [...base, ...exchanged] : base;
  const pool = base.length ? [...turns, ...openings] : openings;
  const ideas = ["轻度", "中度", "大胆"].map((scope) => {
    const candidates = pool
      .filter((part) => part.scope === scope && !used.includes(part))
      .map((part) => {
        const title =
          !base.length || (base.length === 1 && base[0] === badge)
            ? part.title
            : base.at(-1).tag + "·" + part.title;
        return card([...base, part], title);
      });
    return candidates.find((item) => !previous.includes(item.title)) ?? candidates[0];
  });
  const repeated = ideas.some((item) => previous.includes(item.title));
  return {
    analysis:
      prefix +
      (repeated ? "这一组离线片段已展示过，部分方向会重复。" : "") +
      (base.length
        ? `从「${parents[0].title}」接下去。现在轮到你决定，要他陪你、给你一句真话，还是为你冒险。`
        : "星野说，“记者那部分也在听。”如果先不说出记号是谁留的，他会陪我查到哪一步？"),
    ideas,
    recommendation: "先试「" + ideas[0].title + "」。" + clips.get(ideas[0].sample.at(-1)).reason,
  };
}

export function sampleBranch(idea) {
  const parts = idea.sample.map((key) => clips.get(key));
  const scenes = parts.map(({ title, text }) => ({ title, text }));
  const at = parts.indexOf(postcard);
  let reply = parts.at(-1).reply;
  if (at !== -1) {
    if (scenes.length < 3) scenes.splice(at, 0, { title: badge.title, text: badge.text });
    else scenes[at].text = badge.text + "\n" + scenes[at].text;
    if (parts.at(-1) !== postcard)
      reply = "△ 明信片就在我手边，一截短短的燕尾从星野的相机包下露出来。\n" + reply;
  }
  scenes[0].text = "△ 我跨上后座，按住他正要拧钥匙的手。\n" + scenes[0].text;
  return {
    keep: "让他先送我回家",
    take: idea.choice,
    scenes,
    echo: { node: "n7", replace: "s2", text: reply },
  };
}
