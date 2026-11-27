# 分子工坊 · 用原子搭分子

一个打开就能玩的化学小游戏：把原子当积木，拖到正确的位置上，拼出**真实结构**的分子。

原子坐标来自 [PubChem](https://pubchem.ncbi.nlm.nih.gov/) 的真实 3D 数据，15 个分子全部是立体的，
不是平面示意图。

![游戏画面](docs/gameplay.png)

## 在线试玩

👉 **https://mizuki198.github.io/huaxue-zuoye/**

> 也可以下载后直接双击 `index.html` 玩，不需要安装任何东西，也不需要联网。

## 怎么玩

1. 左边（手机上是顶栏「分子」按钮）选一个分子
2. 把底部原子盘里的原子拖到场景中的同色空位上，靠近会自动吸附并成键
3. 全部原子就位就过关，弹出这个分子的知识卡

详细说明见 **[说明书.md](说明书.md)**。

## 特色

- **真实 3D 坐标**：不是手画的示意图，每个原子的位置都来自 PubChem 的构象数据
- **手机可玩**：单指拖动旋转、双指捏合缩放、左下摇杆平移，有专门的分子抽屉
- **纯静态**：游戏本体只有 4 个文件，没有构建步骤、没有后端、没有依赖安装
- **会记住进度**：拼完的打勾，下次打开直接回到上次那个分子
- **可以调手感**：视角旋转 / 缩放 / 平移三项灵敏度都能单独调，设置存在本地

## 分子列表

| # | 分子 | 化学式 | 原子数 | 键数 | 坐标来源 |
|---:|---|---|---:|---:|---|
| 1 | 水 | H2O | 3 | 2 | PubChem 3D |
| 2 | 二氧化碳 | CO2 | 3 | 2 | PubChem 3D |
| 3 | 甲烷 | CH4 | 5 | 4 | PubChem 3D |
| 4 | 氨 | H3N | 4 | 3 | PubChem 3D |
| 5 | 乙醇 | C2H6O | 9 | 8 | PubChem 3D |
| 6 | 苯 | C6H6 | 12 | 12 | PubChem 3D |
| 7 | 乙酸 | C2H4O2 | 8 | 7 | PubChem 3D |
| 8 | 布洛芬 | C13H18O2 | 33 | 33 | PubChem 3D |
| 9 | 咖啡因 | C8H10N4O2 | 24 | 25 | PubChem 3D |
| 10 | 葡萄糖 | C6H12O6 | 24 | 24 | PubChem 3D |
| 11 | 阿司匹林 | C9H8O4 | 21 | 21 | PubChem 3D |
| 12 | 胆固醇 | C27H46O | 74 | 77 | PubChem 3D |
| 13 | 蔗糖 | C12H22O11 | 45 | 46 | PubChem 3D |
| 14 | 紫杉醇 | C47H51NO14 | 113 | 119 | 本地生成 3D |
| 15 | 海葵毒素 | C164H256Na2O68S2 | 492 | 521 | 本地生成 3D |

超过 40 个原子的分子会自动进入「查看模式」（直接展示完整结构），
可以随时点「切换到拼装模式」硬拼。

## 技术实现

- 纯静态前端，4 个文件共 737 KB：`index.html` + `game.js` + `data/molecules.js` + `vendor/three.min.js`
- 渲染用 [three.js](https://threejs.org/) r128（UMD 版，普通 `<script>` 引入，所以 `file://` 双击也能跑）
- 球棍模型：原子球按范德华半径缩放，化学键用圆柱，双键偏移成两根
- 相机是自己写的球坐标轨道相机，支持惯性、补间、包围球自动取景
- 触屏与鼠标走同一套指针事件，拖拽时球严格跟随指针（实测偏差 0.00 px）

## 3D 坐标是怎么来的

PubChem 对**重原子数超过 50** 的结构不提供 3D 坐标（实测紫杉醇、海葵毒素都返回 404），
所以这两步是这样补的：

1. 先按 PubChem 给的 3D 坐标直接用（13 个分子）
2. PubChem 没有 3D 的，用 [openchemlib](https://github.com/cheminfo/openchemlib-js) 的构象生成器
   在本地算一个，写进数据文件（紫杉醇、海葵毒素）
3. 生成前要把盐的平衡离子剥掉单独处理——构象生成器要求单一连通分量，
   海葵毒素带两个 Na⁺，是先算主链再挂回去的

## 已知限制

- **紫杉醇、海葵毒素是计算构象，不是实验结构**，手性中心的绝对构型可能与 PubChem 记录不同
- 海葵毒素那两个 Na⁺ 的位置是手工摆的（离最近原子 2.4 Å），不是真实的离子配位环境
- 在线搜索大分子时，PubChem 没有 3D 的话会在浏览器里用力场松弛一个近似构象，
  环的立体化学不保证

## 目录结构

```
index.html          页面与样式
game.js             全部逻辑（渲染、交互、UI）
data/molecules.js   分子数据（坐标、键、知识卡文案）
vendor/three.min.js three.js r128
docs/               README 用图
README.md
说明书.md
```

## 数据与许可

- 分子结构数据来自 [PubChem](https://pubchem.ncbi.nlm.nih.gov/)（美国国立卫生研究院，公有领域）
- [three.js](https://github.com/mrdoob/three.js) 以 MIT 协议发布，`vendor/three.min.js` 里保留了原始版权声明
- 构象生成使用 [openchemlib-js](https://github.com/cheminfo/openchemlib-js)（BSD-3-Clause），仅构建期使用，不随网页发布

本项目未附许可证文件。如果希望别人能自由使用和修改，建议加一个
[MIT](https://choosealicense.com/licenses/mit/) 之类的许可证。
