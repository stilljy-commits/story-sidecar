import assert from 'node:assert/strict';
import { storyText, buildSnapshot, branchKeys } from '../core.js';

const book = ['夏雨', '林松'].map(name => ({ name, content: '姓名：' + name }));
function snapshot(...messages) {
    const chat = messages.map(mes => ({ mes, name: '群像' }));
    return buildSnapshot({ chat, card: {}, entries: book, floor: chat.length - 1, userName: '李明', query: '' });
}
const names = (...messages) => snapshot(...messages).people.map(p => p.name);
const scene = (place, time, names = '') => '<SceneInfo>\n地点：' + place + '\n时间：' + time
    + (names ? '\n在场角色：\n' + names : '') + '\n</SceneInfo>';
const previous = scene('茶馆', '10:10', '- 夏雨|客人') + '她端起茶杯。';
const same = scene('茶馆', '10:13') + '她低头看着你。';
assert.deepEqual(names(previous), ['夏雨']);
assert.deepEqual(names(previous, same), ['夏雨']);
assert.deepEqual(names(previous, same, same), []);
assert.deepEqual(names(previous, same.replace('茶馆', '宿舍')), []);
assert.deepEqual(names(previous, same.replace('10:13', '12:13')), []);
assert.deepEqual(names(previous, scene('茶馆', '10:12','无人') + '她低头看着你。'), []);
assert.deepEqual(names('〔李明〕「你好」\n〔夏雨〕「你见过林松吗？」'), ['夏雨']);
assert.deepEqual(names('【夏雨】「你好」\n夏雨转身离开。'), []);
assert.deepEqual(names('林松在电话里说：“你好。”'), []);
assert.deepEqual(names('你想起林松笑了。'), []);
assert.deepEqual(names('【夏雨】我们走吧。'), ['夏雨']);
assert.deepEqual(names('你拉住夏雨的手。'), ['夏雨']);
assert.deepEqual(names('夏雨把茶壶放下。'), ['夏雨']);
assert.deepEqual(names('<wechat>\n〔夏雨〕「远程消息」\n</wechat>'), []);
assert.deepEqual(names('<wave_plan>'+previous+'</wave_plan><content>〔林松〕「到了」</content>'), ['林松']);
assert.deepEqual(names('<scene_card>{"present_characters":["林松","李明"]}</scene_card>'), ['林松']);
assert.equal(storyText('她问：“几点了？”\n【新面板】\n电量：30\n进度：85%'), '她问：“几点了？”');
assert.equal(storyText('留下。\n<unknown>日期：今天\n任务：无\n世界线：未完成</unknown>'), '留下。');
assert.equal(storyText('留下。\n<unknown>她轻声问：“下雨了？”</unknown>'), '留下。\n她轻声问：“下雨了？”');
assert.equal(storyText('前置<content>保留。##分界附录</content>', '##分界'), '保留。');
assert.equal(storyText('她说：“1。”\n他说：“2。”'), '她说：“1。”\n他说：“2。”');
assert.equal(storyText('保留。\n{\n"score": 1\n}'), '保留。');
assert.equal(storyText('保留。\n|键|值|\n|---|---|\n|x|5|'), '保留。');
assert.equal(storyText('保留。\n[甲|走开]\n[乙|留下]'), '保留。');
assert.deepEqual(branchKeys([{ mes: '正文', name: '群像', swipes: ['正文','其他'], swipe_id: 0 }]).length, 1);
console.log('场景回归通过');
