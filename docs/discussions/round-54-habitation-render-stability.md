# 第 54 轮：跑 tick 时已建成的房屋不再闪掉

- 日期：2026-12-27
- 状态：已修复并通过回归验收。
- 边界：只动前端投影层与取数方式，没改模拟、存档格式、API 返回结构。

## 用户原话

> 世界模拟开启运行后，每过一个tick已经固定的房屋就会重新刷新一次，观感很差

## 根因

- `web/App.tsx` 只在 `habitation.tick === state.tick` 时把投影传给地图：运行中每推进一步 tick，这份数据就先变成 `null`，等 `/api/habitation` 约 200–290 ms 的响应回来才重新给值。
- `web/WorldView.tsx` 的投影 effect 以 `[world, habitation, selectedHouseId]` 为依赖，每次收到新数据都把整组 `InstancedMesh` 清掉、释放几何体/材质/程序再重建。两件事叠起来：每个 tick 都有一小段没有任何房舍，随后全部重新上传缓冲。

## 修复

- `web/App.tsx`：最后一份「已完成」的投影一直留在屏幕上，新的一份到了就整体换下；只有重置世界时才清空。响应里的 `tick` 已经说明它反映哪一时刻，不再用「和当前 tick 不相等」来隐藏它。
- `web/WorldView.tsx`：房舍与田块的 GPU 层挂在 renderer runtime 上，一个世界只建一次；实例容量按需扩容（每次至少 1.5 倍且不少于 64），字段变化时只改 `count`、矩阵、颜色与 `needsUpdate`。选中光圈也复用。世界对象换了才释放整层。
- 实例数量变化（有人立新户、旧户消失）仍在同一个网格里增减，位置和颜色改在原来的缓冲上；射线拾取走 `InstancedMesh.count`，多分配的容量不会被点到。

## 验收

- Playwright 探针在 8788 生产包连续跑 16 个 tick（896→911），每 75 ms 取一次画布上的 `data-habitation-tick` / houses / fields：
  - 修复前（tick 885→895，75 样本）：16 个样本 `houses=0` 且 tick 属性为空；WebGL 统计 `createBuffer 187 / deleteBuffer 132 / createProgram 11 / deleteProgram 11`。
  - 修复后（112 样本）：`emptyHouses=0`、`emptyTickAttr=0`、无滞后超过 1 tick、无超前；`bufferData=0`，`bufferSubData=112`，其余建/删缓冲、程序、纹理全为 0。房舍 2624→2621（自然并户/消失），田块 918→919，收尾 `tick=912`、画布 `habTick=912`。
- `npm run typecheck`、`npm run build` 通过；`npm test` 37 个测试文件 370 项通过。
- 验收前先 `POST /api/save` 存下 tick 896（17,783,571 字节），重启生产服务后确认 `tick=896, revision=1416, population=4970` 原样恢复。
