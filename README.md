# CareLoop 宠家护 — iOS / Android 家庭与宠物健康协同 App

一款基于 **React 19 + Capacitor 7（iOS & Android 原生工程）+ Cloudflare Workers + 亚太区（APAC）D1 边缘数据库** 的移动端家庭与宠物健康协同本，专注解决多宠/老龄宠、异地慢病父母与多成员家庭的「**忘喂药、重复喂药中毒、体检指标散落、换医院病史断层**」四大痛点。

- **云端在线体验（Cloudflare Workers + APAC D1）**：https://careloop.roomfit-lab.workers.dev
- **GitHub Pages 镜像**：https://qq1605897218-bot.github.io/careloop-app/
- **Android APK 自动构建**：每次推送自动通过 GitHub Actions 生成可安装的 `CareLoop-Android-Debug-APK`（在仓库 **Actions → Build Mobile Apps** Artifacts 下载）

## 核心能力

1. **全员邮箱账号制家庭空间**
   - 严格邮箱 + PBKDF2 密码账号登录，支持 **6 位家庭邀请码**邀请家人加入同一健康本，记录每次喂药/测量的真实操作人与时间。
   - 新家庭自动预置示范档案（11 岁肾衰布偶猫「糯米」+ 异地慢病妈妈「李阿姨」），随时可新增/编辑/删除任意宠物、父母或儿童档案。
2. **4 小时防重喂安全锁 + 药盒扫码 1 秒打卡**
   - 服务端与客户端双重校验：若其他家人在保护窗口（默认 4 小时）内已打卡同一味药，再次点击将弹出红屏拦截并显示**谁在几分钟前喂过**，防止重复喂药风险。
   - 每个任务支持生成可打印的**药盒 / 猫粮桶专属二维码**，扫码 1 秒直达打卡页。
3. **解决「没点开手机也会忘」的三重强提醒**
   - **原生手机锁屏闹钟**：iOS / Android 原生 App 走 `@capacitor/local-notifications`（Android `SCHEDULE_EXACT_ALARM` + `POST_NOTIFICATIONS`，iOS `Time-Sensitive` 通知）。
   - **动态 `.ics` 系统日历订阅**：每个家庭拥有专属 `.ics` 订阅源，订阅进 iPhone/安卓系统日历后无需打开 App 也会准点锁屏响铃。
   - **Cloudflare Cron 超时家人兜底告警**：后台每 15 分钟巡检一次 D1，一旦用药超时未打卡或监测到危急血压/血糖，自动推送到飞书、钉钉、企业微信或 iOS Bark 提醒其他家人兜底。
4. **原生权限中心 + 手环 / 蓝牙医疗外设联动**
   - **原生系统健康中枢**：
     - iOS：`ios/App/App/AppDelegate.swift` 内置 `HealthSyncPlugin`（真实调用 Apple `HKHealthStore` 读取心率、血压、血糖、体重、血氧）与 `Info.plist` / `App.entitlements` 权限声明。
     - Android：`android/app/src/main/AndroidManifest.xml` 与 `HealthSyncPlugin.java` 完整声明 `POST_NOTIFICATIONS`、`SCHEDULE_EXACT_ALARM`、`BLUETOOTH_SCAN/CONNECT` 与 **Android Health Connect** 权限及设置跳转。
   - **标准 BLE GATT 蓝牙直连（`src/bleParser.ts`）**：支持直连符合国际 Bluetooth SIG 标准的蓝牙血压计（`0x1810` IEEE-11073 SFLOAT 解码）、心率手环/带（`0x180D`）、蓝牙体重秤（`0x181D`）、蓝牙血糖仪（`0x1808`），并提供 4 组真实二进制 GATT 报文模拟实测。
   - **iPhone 快捷指令自动化接口（`/api/ingest/vitals`）**：生成个人 `cld_...` 密钥，零上架成本即可让 Apple Watch / 苹果健康每天自动推入云端。
5. **异常指标标红趋势图 & 给医生看的 1 页纸病历摘要**
   - 按猫/狗/成人自动匹配临床参考区间（体重/肌酐 CREA/BUN/SDMA/ALT/血压/空腹与餐后血糖/心率/血氧），自动标红偏高/偏低/危急值与体重骤降预警。
   - 一键打印/导出 **1 页纸结构化病历摘要**（高亮过敏禁忌、在服药物清单、异常指标明细），支持生成免登录**只读就诊分享链接**给兽医或主治医生看。

## 本地开发与双端打包

```bash
# 1. 安装依赖
npm install

# 2. 本地前端开发 / 生产构建
npm run dev
npm run build

# 3. 同步静态资源到 Android & iOS 原生工程
npm run cap:sync

# 4. 打开 Android Studio 编译安装 APK（Windows / macOS / Linux）
npm run cap:android

# 5. 在 macOS 上打开 Xcode 签名运行到 iPhone / TestFlight
npm run cap:ios

# 6. 部署 Cloudflare Workers + APAC D1
npm run cf:deploy
```
