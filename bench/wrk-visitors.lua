-- Returning visitors for bench/run.mjs, appended to wrk-report.lua for a run: the script's argument names a file of
-- Cookie headers, one visitor per line, and each request takes the next one, so no one session is shared by every
-- connection. Each thread starts at its own place in the list.
local threads = 0
setup = function(thread)
  thread:set("first", threads * 8)
  threads = threads + 1
end

local visitors = {}
local index = 0
init = function(args)
  for line in io.lines(args[1]) do
    if line ~= "" then visitors[#visitors + 1] = line end
  end
  index = (first or 0) % #visitors
end

request = function()
  index = index % #visitors + 1
  return wrk.format(nil, nil, { Cookie = visitors[index] })
end
