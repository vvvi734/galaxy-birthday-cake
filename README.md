# 星河粒子生日蛋糕 · 私人版

一个 3D 粒子生日蛋糕网页，改一行配置就能换成给谁的祝福。

- 站点地址：https://vvvi734.github.io/galaxy-birthday-cake/
- 上游项目：[zwxll/galaxy-birthday-cake](https://github.com/zwxll/galaxy-birthday-cake)（作者抖音 `Vvxxx1223`）

## 怎么改祝福

只改 `blessing.json`，提交后 GitHub Actions 会自动重新构建并发布，1~2 分钟后生效：

```json
{
  "greeting": "Happy Birthday",
  "to": "小美",
  "age": "22",
  "lines": [
    "生日快乐！",
    "愿这一岁，爱与好运同在，",
    "星河长明，温柔与惊喜如约而至，",
    "岁岁欢愉，万事胜意。"
  ],
  "sender": "",
  "fireworkText": "",
  "theme": "pinkGold"
}
```

- `greeting`：页面左上角的英文大字
- `to`：称呼，会自动补 `TO: ` 前缀
- `age`：年龄，会变成蛋糕顶上的 3D 数字
- `lines`：逐字打印的祝福，一行一句
- `sender`：署名，留空则不显示
- `fireworkText`：烟花文字，留空默认「生日快乐」
- `theme`：`pinkGold` 梦幻彩虹 / `auroraIce` 冰蓝极光 / `matchaGold` 抹茶金辉 / `violetNebula` 紫罗兰星云

页面里也能临时改：点「祝福」按钮编辑，存在浏览器本地；`blessing.json` 决定的是所有人第一次打开看到的内容。

## 部署方式

仓库里不放构建产物，只放配置文件。每次推送到 `main`：

1. 拉取上游原始项目
2. 用 `customize.mjs` 把 `blessing.json` 写进源码
3. `npm run build`
4. 发布到 GitHub Pages

## 版权

页面视觉与交互均来自上游作者 [zwxll](https://github.com/zwxll)，仅作私人祝福用途，未做二次分发或商用。
