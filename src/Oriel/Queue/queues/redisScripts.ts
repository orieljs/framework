/**
 * Lua scripts for the redis driver, adapted from Laravel's Illuminate\Queue\LuaScripts. Keys: `queues:<name>` (list),
 * `:delayed` and `:reserved` (sorted sets scored by Unix seconds), `:notify` (list, one entry per ready job).
 */

/** KEYS: queue, notify. ARGV: payload. */
export const PUSH = `
redis.call('rpush', KEYS[1], ARGV[1])
redis.call('rpush', KEYS[2], 1)
return 1
`

/**
 * Pops a job and reserves it until ARGV[1], bumping attempts. Laravel re-encodes the payload with cjson, which turns
 * `[]` into `{}`; Oriel payloads always start with `{"attempts":N,`, so the count is replaced as text instead.
 * KEYS: queue, reserved, notify. ARGV: reserved-until. Returns {job, reserved}.
 */
export const POP = `
local job = redis.call('lpop', KEYS[1])
local reserved = false
if (job ~= false) then
  local attempts = string.match(job, '^{"attempts":(%d+),')
  if attempts then
    reserved = '{"attempts":' .. (tonumber(attempts) + 1) .. ',' .. string.sub(job, string.len(attempts) + 14)
  else
    reserved = job
  end
  redis.call('zadd', KEYS[2], ARGV[1], reserved)
  redis.call('lpop', KEYS[3])
end
return {job, reserved}
`

/** Moves a reserved job to the delayed set. KEYS: delayed, reserved. ARGV: reserved payload, available-at. */
export const RELEASE = `
redis.call('zrem', KEYS[2], ARGV[1])
redis.call('zadd', KEYS[1], ARGV[2], ARGV[1])
return 1
`

/** Moves jobs whose score is due from a sorted set onto the queue. KEYS: from, queue, notify. ARGV: now. */
export const MIGRATE_EXPIRED_JOBS = `
local val = redis.call('zrangebyscore', KEYS[1], '-inf', ARGV[1])
if (next(val) ~= nil) then
  redis.call('zremrangebyrank', KEYS[1], 0, #val - 1)
  for i = 1, #val, 100 do
    redis.call('rpush', KEYS[2], unpack(val, i, math.min(i + 99, #val)))
    for j = i, math.min(i + 99, #val) do
      redis.call('rpush', KEYS[3], 1)
    end
  end
end
return #val
`

/** KEYS: queue, delayed, reserved. */
export const SIZE = `
return redis.call('llen', KEYS[1]) + redis.call('zcard', KEYS[2]) + redis.call('zcard', KEYS[3])
`

/** KEYS: queue, delayed, reserved, notify. Returns how many jobs were removed. */
export const CLEAR = `
local size = redis.call('llen', KEYS[1]) + redis.call('zcard', KEYS[2]) + redis.call('zcard', KEYS[3])
redis.call('del', KEYS[1], KEYS[2], KEYS[3], KEYS[4])
return size
`
