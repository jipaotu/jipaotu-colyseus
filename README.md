# 极跑兔 Colyseus 100人房 (Railway)
- 房间 gun100, 上限100人/房, 同 roomCode+map 同房, 无码随机匹配
- 门槛: 王者(胜场>=300)或VIP>=1 才能进; VIP档位1-5优先级递增(至尊黑钻最高), 王者优先级0
- 同步: move 坐标 / hit 扣血 / badge 王者+VIP标志
- 健康检查 GET /health
- 本地测试: npm install && npm start, 另开终端 npm test (6项)
- Railway: Trial免费不绑卡; PORT 由 Railway 注入; 部署后需生成公开域名(Settings>Networking>Generate Domain), wss://域名 即客户端地址
- 诚实限制: wins/vipTier 客户端上报, 收费上线前必须服务端权威校验; 房满100人直接拒绝(客户端转机器人), 未做踢低优先级; Railway Trial $5额度/休眠, 50-100人同时在线为估计未压测
- v234
