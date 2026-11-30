# 乡建 · 大理声场

![大理声场山水印章](screens/作品Logo.png)

大理站数智乡建黑客松 · 文创文旅赛道 · yunshu-dali

在 1986、2026、2046 三个年代的大理街巷中寻找声音、烤乳扇、做白族扎染，再到大集混音，最后把声音炼成一枚可以带走的信物。

[进入大理声场](https://mjwyunshu-cloud.github.io/dali-sound/) · [作品介绍](作品简介.txt)

![2046 年的大理街景](screens/作品截图-2046大理街景.jpg)

2046 年的「生态奇观」新增了声波育菌温室。推窗引风，用夏雨、三弦或蝉鸣喂大菌伞，把发光菌交给小熊可获得 1 枚稻米币。

![2046 年的生态温室与发光菌](screens/作品截图-2046生态温室.jpg)

![第三幕声音当铺](screens/作品截图-声音当铺.jpg)

## 运行作品

安装 Node.js 24，在项目目录中运行以下两行，然后用浏览器打开 http://127.0.0.1:18643/ 。

```sh
node prepare.mjs
node server.mjs
```

烤乳扇、扎染和大集混音台每次入场使用 1 枚稻米币。

## 乡建接入与验证

服务端实现乡建 DAO 授权、积分订单核验与广场发帖授权。外部服务模式需要本应用在对应平台登记的凭证和 HTTPS 返回地址。配置字段见 `.env.test.example`。将配置写入服务器的 `.env` 后，以 `node --env-file=.env server.mjs` 启动。玩家可以复制声景文案，到乡建广场确认发布。

运行项目自带的接口测试，可复验登录、取消、单次入场、重试与回执恢复。

```sh
node --test tests/backend.test.mjs
```

[大理站官方作品页](https://soda.fan/event/xjdao-dali/hackathon/3n37nk62dsdrq/projects/3n3hkfzchdvha)

温室的夏雨声取材自 Borgory 的 [Soft Rain in Forest Raindrops fall on leaves](https://freesound.org/people/Borgory/sounds/678435/)，使用 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) 授权。
