export const npcRoles = '店员|服务员|前台|保安|门卫|司机|护士|医生|路人|摊主|摊贩|收银员|售票员|乘务员|志愿者|老板娘|店主|老板|掌柜|侍者|侍卫|卫兵|守卫|警察|记者|老师|导游|同学';
const rosterKey = /^(?:当前)?(?:在场(?:互动)?(?:男女?|女)?(?:人物|角色|人员|名单)?|出场人物|present(?:_?(?:people|characters))?|scene_?cast)$/iu;
const sceneKey = /^(?:当前场景|场景(?:信息|状态)?|环境(?:信息)?|世界档案|世界状态|剧情状态|状态|scene|world|environment)$/iu;
const profileKey = /^(?:(?:男性|女性)?角色(?:档案|资料|列表)|人物(?:档案|资料|列表)|交往对象列表|characters|profiles)$/iu;
const nameLabel = /(?:^|[\n〈<【〔])\s*(?:[-*]\s*|\*\*)?(?:姓名|名字|全名|角色名|本名|name)(?:\*\*)?\s*[:：]\s*[「“"『]?([^<>〉】〕\]」”"』\n，。；;、|：:（(]+)/iu;
const aliasLabel = /(?:^|[\n〈<【〔])\s*(?:[-*]\s*|\*\*)?(?:别名|昵称|外号|简称|代号|称呼|aliases?)(?:\*\*)?\s*[:：]\s*([^\n<>〉】〕。；;]+)/giu;
const separators = /[、，,|/／；;\n]+/u;
const knownName = /^(?:[\p{Script=Han}]{2,8}(?:[·・][\p{Script=Han}]{1,8})?|[\p{Script=Latin}][\p{Script=Latin}'’-]*(?:[ .][\p{Script=Latin}][\p{Script=Latin}'’-]*){0,3})$/u;
const excludedNames = /^(?:玩家|旁白|系统(?:播报)?|助手|主角|user|char|NPC|没有|未出现|不详|未知|暂无|无|离场|人物|角色|电话|屏幕|广播|录音|短信|县城|城市|世界|校园|学校|正文|状态|场景|剧情|对话|故事|时间|地点|位置|姓名|数量|总数|备注)$/iu;
const suppliedName = /^[\p{Script=Han}\p{Script=Latin}][\p{Script=Han}\p{Script=Latin}\d·・ .'’-]{0,23}$/u;
const subjectLead = /(?:^|[，、,:：”」』"）)])\s*(?:(?:这时|此时|这会儿|忽然|随后|一旁的|旁边的|面前的|身边的|角落里的|门边的)[，,\s]*)?$/u;
const npcLead = /(?:^|[，、])\s*(?:一名|一个|一位|那位|这位|旁边的)(?:[^，。、]{1,10}的)?$/u;
const modifiers = '(?:(?:也|又|还|才|正在|正|仍|就|便|却|已经|仍然|这才|忽然|随后|先|低声|轻声|小声|轻轻|慢慢|笑着|皱着眉|终于|立刻|连忙|赶紧|微微|顺手|下意识地)\\s*){0,4}';
const speech = '说道|说[了着完起出罢：:]|说(?=[“「『"])|问道|问[了问起：:]|问(?=[“「『"])|回答|回应|接话|插话|反问|解释|补充|应了一声|嘟囔|喊道|开口|叫住';
const visible = '点了点头|点头|摇了摇头|摇头|抬起头|抬头|低头|抬眼|抬眸|叹气|叹了口气|轻笑|笑了|皱眉|皱了皱眉|看向|望向|盯着|听见(?:脚步|敲门|门外)|转身|伸(?:手|到|出)|递[给过来出]|接过|站(?:起来|起|在|着)|坐(?:下|在|着)|靠(?:在|过来)|扶住|拉住|围过来|拿起|推开|停下|停住|垂下|眨眼|抿嘴|愣了|沉默|没说话|没有说话|的(?:脸色|眉毛|语速)(?:一下子|忽然|微微|像|快得|变了|陡然|[“「])';
const arrivals = '(?:推门|从[^，。]{1,12})?(?:进来|走进来|走了进来|走进(?:了)?|走到|走过来|走近|跑过来|赶过来|回到|回来了|出现在|来到|迎[上过]来)|正等在|留在';
const exits = '离场|离席|离开(?=了|这里|房间|教室|客厅|门口|人群|现场|他们|我们|[，、]|$)|走远|走出去|走出(?:了)?(?:房门|教室|会场|房间|咖啡店|大门|门口)|出了门|转身离开|起身离开|起身告辞|告辞离开|先行离开|退了出去|已经不在';
const remote = /^(?:在(?:电话|手机|对讲机|耳机)(?:里|中|另一端|那头)|(?:隔着|通过)(?:电话|手机|对讲机)|(?:的声音)?从(?:电话|手机|对讲机|耳机))/u;
const messageOnly = /^(?:发来(?:消息|短信|语音)|发(?:了)?(?:条|一条)?(?:微信|短信|语音))/u;
const remoteBefore = /(?:听筒里|电话那头|电话里|视频里|屏幕上)[，,:：]?\s*$/u;
const recalled = /(?:想起|回忆|回想|提起|提到|谈起|听说|据说|念起|昨天|上次|曾经|当年|梦见)[^，,:：]{0,16}[，,:：]?\s*$/u;
const nextLocation = /(?:^|\n)\s*(?:【(?:场景切换|转场|地点变更)[：:][^】\n]+】|(?:场景切换|转场|地点变更)\s*[：:][^\n]+)(?:\n|$)/gu;
const quotedSpeech = /“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"/gu;
const startsAction = new RegExp('^' + modifiers + '(?:' + [speech, visible, arrivals].join('|') + ')', 'u');
const leaves = new RegExp('^' + modifiers + '(?:' + exits + ')', 'u');
const leavesAfter = new RegExp('^(?:' + visible + ')[^，、”」』"]{0,8}(?:后|然后|就|便)(?:转身|径直)?(?:' + exits + ')', 'u');
const cameBack = new RegExp('^' + modifiers + '(?:' + arrivals + ')', 'u');
const pronounExit = new RegExp('(?:^|[，,”」』])\\s*(?:他|她|其人)?(?:随后|接着|然后|于是|这才)(?:转身|径直)?(?:' + exits + ')', 'u');
const namedCue = /(?:^|[，,:：”」』"）)])\s*([\p{Script=Han}]{2,6}|[\p{Script=Latin}][\p{Script=Latin} .'’-]{1,30})\s*[：:]\s*[“「『"]/gu;
const npcCue = new RegExp('(?:^|[，、,:：”」』"）)])\\s*(?:(?:一名|一个|一位|那位|这位|那个|这个|旁边的)(?:[^，。、]{1,10}的)?)?((?:男|女)?(?:' + npcRoles + '))', 'gu');
const surname = '欧阳|司马|上官|诸葛|司徒|慕容|夏侯|皇甫|公孙|东方|令狐|长孙|[王李张刘陈杨黄赵吴周徐孙马胡朱郭何林高罗郑梁谢宋唐许韩邓曹彭曾萧肖田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严武戴莫孔向汤章温蓝傅施文庄齐乔宁颜穆凌霍连应冯]';
const surnamed = new RegExp('^(?:' + surname + ')[\\p{Script=Han}]{1,2}$', 'u');
const nameInAction = new RegExp('(?:^|[，、”」』])\\s*(?:(?:这时|此时|一旁的|旁边的|面前的|身边的)\\s*)?((?:' + surname + ')[\\p{Script=Han}]{1,2}?)'
    + '(?=' + modifiers + '(?:' + [speech, visible, arrivals, exits].join('|') + '))', 'gu');
const knownAction = new RegExp('^' + modifiers + '(?:把|将|松开|往[你我他她这那]|端起|放下|抬手|侧过|抬起|挽住|搂住|凑近|挥手|的(?:目光|手指|嘴角|视线|眼神))', 'u');
const npcSource = '本楼正文中的互动人物';

function text(value) {
    if (Array.isArray(value)) value = value[0];
    return typeof value === 'string' ? value.trim() : '';
}

function recordName(record) {
    return text(record?.姓名 ?? record?.名字 ?? record?.全名 ?? record?.name);
}

function presence(record) {
    const state = record && typeof record === 'object' && !Array.isArray(record)
        ? record.在场 ?? record.是否在场 ?? record.present ?? record.inScene : record;
    if (Array.isArray(state)) return presence(state[0]);
    if (state === true || (typeof state === 'string' && /^(?:是|在场|在|true|present)$/iu.test(state))) return true;
    if (state === false || (typeof state === 'string' && /^(?:否|不在场|不在|离场|已离场|false|absent)$/iu.test(state))) return false;
}

function stateScopes(stat) {
    const children = value => Object.entries(value ?? {}).filter(([key, child]) => sceneKey.test(key) && child && typeof child === 'object')
        .map(([, child]) => child);
    const first = children(stat);
    return [stat, ...first, ...first.flatMap(children)];
}

function rosterRows(list) {
    if (typeof list === 'string') return list.split(separators).map(name => [name, null]);
    if (Array.isArray(list)) return list.map(record => [recordName(record) || record, record]);
    if (!list || typeof list !== 'object') return [];
    if (recordName(list)) return [[recordName(list), list]];
    return Object.entries(list).flatMap(([key, record]) =>
        /^(?:男性?|女性?|men|women|male|female)$/iu.test(key) ? rosterRows(record) : [[recordName(record) || key, record]]);
}

function worldKeys(entry) {
    const raw = entry.strategy?.keys ?? entry.keys ?? entry.key ?? [];
    return (Array.isArray(raw) ? raw : String(raw).split(separators)).filter(key => typeof key === 'string').map(key => key.trim());
}

// Cache only parsed labels. Edited text naturally misses the cache.
const labels = new Map();
function indexedNames(body) {
    if (labels.has(body)) return labels.get(body);
    const explicit = text(body.match(nameLabel)?.[1]).replace(/\*\*$/u, '').trim();
    const extras = [...body.matchAll(aliasLabel)].flatMap(([, names]) => names.split(separators).map(name => name.trim().replace(/[「」“”"']/gu, '')));
    const value = { explicit, extras };
    if (body.length < 12000) {
        if (labels.size >= 512) labels.delete(labels.keys().next().value);
        labels.set(body, value);
    }
    return value;
}

function fallbackPerson(name, card) {
    if (!knownName.test(name) || excludedNames.test(name)) return false;
    const description = String(card.description || card.personality || '');
    return Boolean(description) && (text(description.match(nameLabel)?.[1]) === name
        || /^[\p{Script=Latin}]/u.test(name) || /(?:先生|女士|小姐|真人|长老|师姐|师兄)$/u.test(name)
        || /^([\p{Script=Han}])\1$/u.test(name) || surnamed.test(name));
}

function maskProse(latest) {
    const prose = String(latest ?? '').slice(-9000);
    const cut = Array.from(prose.matchAll(nextLocation)).at(-1);
    return (cut ? prose.slice(cut.index + cut[0].length) : prose).replace(quotedSpeech,
        quote => quote[0] + ' '.repeat(quote.length - 2) + quote.at(-1));
}

export function scenePeople(card, latest, stat, delta, userName, entries = [], options = {}) {
    const { info = {}, known = [], carry = [], players = [] } = options;
    const candidates = new Map();
    const aliases = new Map();
    const excluded = new Set([...players, userName, '我', '你', '他', '她', '它', '{{user}}', '他说', '她说']);
    const current = maskProse(options.localText ?? latest);
    const lower = current.toLowerCase();
    const mentionsName = name => lower.includes(name.toLowerCase());
    const valid = name => typeof name === 'string' && suppliedName.test(name) && !excluded.has(name) && !excludedNames.test(name);
    function add(value, source, record, confirmed = false) {
        const name = text(value);
        if (!valid(name)) return;
        const found = candidates.get(name);
        if (!found) candidates.set(name, { name, source, record, confirmed });
        else if ((confirmed || presence(record) === false)
            && (!found.source.startsWith('在场变量') || source.startsWith('在场变量'))) Object.assign(found, { source, record, confirmed });
        else if (record && typeof record === 'object' && found.record == null) found.record = record;
    }

    for (const name of info.names ?? []) add(name, '本楼场景名单', null, true);
    for (const name of known) if (valid(name) && mentionsName(name)) add(name, '人物资料与本楼互动');
    for (const name of carry) add(name, '上一楼场景延续');
    for (const scope of stateScopes(stat)) {
        for (const [key, record] of Object.entries(scope ?? {})) {
            if (rosterKey.test(key)) {
                for (const [name, data] of rosterRows(record)) add(name, '在场变量 · ' + key, data, presence(data) !== false);
            } else if (profileKey.test(key) || /^(已出场角色|人际交往|关系网|[男女]?NPC|活跃NPC档案|NPC网络)$/i.test(key)) {
                for (const [name, data] of rosterRows(record)) {
                    if (/^(已出场角色|人际交往|关系网|[男女]?NPC|活跃NPC档案|NPC网络)$/i.test(key)) {
                        if (typeof name === 'string' && mentionsName(name)) add(name, '已出场档案与本楼互动', data && typeof data === 'object' && !Array.isArray(data) ? data : null, presence(data?.在场 ?? data?.是否在场 ?? data?.present) === true);
                    } else if (presence(data) !== undefined || (typeof name === 'string' && mentionsName(name))) {
                        add(name, '本楼正文与人物档案', data, presence(data) === true);
                    }
                }
            } else if (recordName(record) === key || /^(?:当前活跃对象|当前互动对象)$/u.test(key)) {
                const name = recordName(record) || text(record);
                const data = scope.交往对象列表?.[name] ?? record;
                if (name && (presence(data) !== undefined || mentionsName(name))) {
                    add(name, '本楼正文与人物档案', data, presence(data) === true);
                }
            }
        }
    }
    for (const key of Object.keys(delta ?? {})) {
        if (knownName.test(key) && mentionsName(key)) add(key, '本楼正文与人物状态变化');
    }
    for (const entry of entries) {
        if (entry.enabled === false || entry.disable || !entry.content) continue;
        const body = String(entry.content);
        const { explicit, extras } = indexedNames(body);
        if (valid(explicit) && [explicit, ...extras].some(mentionsName)) {
            add(explicit, '本楼正文与世界书姓名');
            for (const alias of extras) {
                if (!valid(alias)) continue;
                if (!aliases.has(alias)) aliases.set(alias, explicit);
                else if (aliases.get(alias) !== explicit) aliases.set(alias, null);
            }
        }
        for (const name of [text(entry.name || entry.comment), ...worldKeys(entry)]) {
            if (knownName.test(name) && valid(name) && mentionsName(name)) add(name, '本楼正文与世界书关键词');
        }
    }
    for (const [alias, name] of aliases) {
        if (!name || alias === name) continue;
        const candidate = candidates.get(alias);
        if (candidate?.confirmed || presence(candidate?.record) === false) {
            add(name, candidate.source, candidate.record, candidate.confirmed);
        }
        candidates.delete(alias);
    }

    const cardName = text(card?.name);
    if (valid(cardName) && mentionsName(cardName)) add(cardName, '本楼正文与角色卡');
    // Normalize attributed lines before event detection, preserving chronological exits.
    const signed = new Set();
    const normalized = current.replace(/(^|\n)[ \t]*[〔【\[]([\p{Script=Han}·a-zA-Z .'-]{2,24})[〕】\]][ \t]*[：:]?[ \t]*([^\n]+)/gu,
        (line, prefix, label, speech) => {
            const name = label.trim();
            if (/^[“「『"]/.test(speech) || !(candidates.has(name) || aliases.has(name) || surnamed.test(name))) return line;
            return prefix + '〔' + name + '〕「」';
        }).replace(/(^|[\n。！？])[\t ]*[〔【\[（(]([\p{Script=Han}·a-zA-Z .'-]{2,24})[〕】\]）)][ \t]*[：:]?[ \t]*(?=[“「『"])/gu,
        (_, prefix, label) => {
            const name = label.trim();
            signed.add(aliases.get(name) || name);
            if (!aliases.get(name)) add(name, '本楼署名对话');
            return prefix + name + '：';
        });
    const clauses = normalized.split(/[。！？!?；;\n]+|\.\s+/u).filter(clause => clause.trim());
    for (const clause of clauses) {
        for (const [, label] of clause.matchAll(namedCue)) {
            const name = label.replace(/(?:低声|轻声|小声|开口|接着|又)?(?:[说问答]道|说|问|开口)$/u, '');
            if (name.length >= 2 && !/^[他她它我你这那]/u.test(name) && !aliases.get(name)) add(name, '本楼带署名的台词');
        }
        for (const [, name] of clause.matchAll(npcCue)) add(name, npcSource);
        for (const [, name] of clause.matchAll(nameInAction)) {
            if (!aliases.get(name)) add(name, '本楼正文中的具名人物');
        }
    }

    const latestEvents = new Map();
    const spellings = [...candidates.keys(), ...Array.from(aliases).filter(([, name]) => name).map(([alias]) => alias)]
        .sort((left, right) => right.length - left.length);
    if (spellings.length) {
        const spell = spellings.map(name => name.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')).join('|');
        const mentions = new RegExp(spell, 'giu');
        const written = new Map(spellings.map(name => [name.toLowerCase(), name]));
        let lastActor;
        for (const clause of clauses) {
            const acting = new Set();
            for (const match of clause.matchAll(mentions)) {
                const before = clause.slice(0, match.index);
                const spelling = written.get(match[0].toLowerCase());
                const name = aliases.get(spelling) || spelling;
                const after = clause.slice(match.index + match[0].length).trimStart();
                if (/^[\p{Script=Latin}]/u.test(spelling) && (/[a-z]$/iu.test(before) || /^[a-z]/iu.test(after))) continue;
                if (remoteBefore.test(before) || /(?:电话|微信|视频|语音|短信|回忆|梦中)[里中那头]*[，：:]?\s*$/u.test(before)) {
                    latestEvents.set(name, 'remote');
                    continue;
                }
                const subject = subjectLead.test(before) || (candidates.get(name)?.source === npcSource && npcLead.test(before));
                if (recalled.test(before)) continue;
                if (!subject) {
                    if (/(?:你|我)(?:轻轻|伸手|走过去)?(?:拉住|牵住|拍了拍|抱住|递给|扶住)$|(?:坐|站)在(?:你|我)(?:对面|身边|面前|旁边)的$/u.test(before)
                        && !/^(?:的(?:照片|画像|电话|消息)|发来)/u.test(after)) latestEvents.set(name, 'active');
                    continue;
                }
                if (leaves.test(after) || leavesAfter.test(after)) latestEvents.set(name, 'exit');
                else if (remote.test(after) || (messageOnly.test(after) && !latestEvents.has(name) && !candidates.get(name)?.confirmed)) {
                    latestEvents.set(name, 'remote');
                }
                else if (cameBack.test(after) || /^[：:]\s*[“「『"]/u.test(after) || startsAction.test(after)
                    || (candidates.get(name)?.source !== npcSource && knownAction.test(after))) {
                    latestEvents.set(name, cameBack.test(after) ? 'arrives' : 'active');
                    acting.add(name);
                }
            }
            const actor = acting.size === 1 ? [...acting][0] : null;
            if (actor && pronounExit.test(clause)) latestEvents.set(actor, 'exit');
            else if (!acting.size && lastActor && /^\s*(?:他|她)/u.test(clause) && pronounExit.test(clause)) latestEvents.set(lastActor, 'exit');
            lastActor = actor;
        }
    }
    const present = candidate => {
        const event = latestEvents.get(candidate.name);
        if (event === 'exit' || event === 'remote' || (presence(candidate.record) === false && event !== 'arrives')) return false;
        if (info.complete && !info.names.some(n => (aliases.get(n) || n) === candidate.name) && event !== 'arrives') return false;
        return candidate.confirmed || event === 'active' || event === 'arrives'
            || (!info.complete && carry.includes(candidate.name) && !event);
    };
    const people = [...candidates.values()].filter(present).sort((a, b) => Number(b.confirmed) - Number(a.confirmed));
    for (const person of people) {
        if (signed.has(person.name)) person.source = info.names?.includes(person.name) ? '场景名单、署名对话' : '本楼署名对话';
        else if (person.source === '上一楼场景延续' && latestEvents.has(person.name)) person.source = '本楼现场互动';
    }
    if (!info.complete && !excluded.has(cardName) && !/(?:电话那头|回忆起|梦见|发来消息|独自一人)/.test(current) && !(options.localText !== undefined && !mentionsName(cardName)) && !people.length && !latestEvents.has(cardName) && presence(candidates.get(cardName)?.record) !== false && fallbackPerson(cardName, card ?? {})) {
        people.push({ name: cardName, source: '当前角色卡', confirmed: false });
    }
    return people.filter(person => person.source !== npcSource || /^[男女]/u.test(person.name)
        || !people.some(other => other.source === npcSource && /^[男女]/u.test(other.name) && other.name.slice(1) === person.name)).slice(0, 32);
}
