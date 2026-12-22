#!/usr/bin/env ruby
# frozen_string_literal: true
# Adds the AI-only animals the 2020 client knows about but our data lacked.
#   1. reads the client's animal-info table (reference/2020-client-decoded/client.readable.js): case <id var> -> aniName / aniCol / skinName
#   2. appends the missing AI creatures to food/ai-creatures-2020.json (client ids from the table; biomes/xp/eater tiers are ASSUMED and labelled)
#   3. draws ORIGINAL art for them (portrait + 4 walk frames, in the client's own animal colour) into client/original-art/ai/<key>/
# Nothing is fetched from mope.io and no live sprite is copied; the client already draws these classes from its own skin parts.
# usage: ruby tools/add_ai_animals.rb [--check]
require "json"
require "zlib"
require "fileutils"

ROOT = File.expand_path("..", __dir__)
CLIENT = File.join(ROOT, "reference/2020-client-decoded/client.readable.js")
AI_JSON = File.join(ROOT, "food/ai-creatures-2020.json")
ART = File.join(ROOT, "client/original-art/ai")

# ASSUMED gameplay numbers (the live values are not recoverable): [biomes, xp min, xp max, eater tier min, max, behaviour]
WANTED = {
  "Deer"         => [%w[land], 800, 12_000, 5, 17, "wander, flee from larger animals"],
  "Frog"         => [%w[land], 100, 3_000, 2, 9, "hop near lakes, flee"],
  "Ostrich"      => [%w[desert], 3_000, 30_000, 8, 17, "wander, fast flee"],
  "Baby Ostrich" => [%w[desert], 150, 150, 4, 10, "follows an ostrich"],
  "Pelican"      => [%w[ocean], 1_500, 18_000, 7, 17, "glides along the shore, flees"],
  "Falcon"       => [%w[land], 600, 8_000, 5, 17, "wander, flee"],
  "Snowy Owl"    => [%w[arctic], 400, 6_000, 4, 15, "wander, flee"],
  "Pigeon"       => [%w[land], 60, 2_000, 2, 8, "wander, flee"],
  "Toucan"       => [%w[land], 500, 7_000, 4, 14, "wander, flee"],
}.freeze

src = File.read(CLIENT, encoding: "UTF-8").scrub.lines
ids = {}
src.each { |l| ids[$1] ||= $2.to_i if l =~ /^var (a0_0x\h+) = (\d+);/ }
table = {}
src.first(1400).each_with_index do |l, i|
  next unless l =~ /^\s*case (a0_0x\h+):/
  win = src[i + 1, 8].join
  next unless win =~ /aniName = "([^"]*)"/
  name = $1
  table[name] ||= { id: ids[$1.to_s] || ids[l[/a0_0x\h+/]], col: win[/aniCol = "([^"]*)"/, 1], skin: win[/skinName = "([^"]*)"/, 1] }
end

doc = JSON.parse(File.read(AI_JSON, encoding: "UTF-8"))
have = doc["creatures"].map { |c| c["key"] }
added = []
WANTED.each do |name, (biomes, lo, hi, tmin, tmax, beh)|
  info = table[name] or (warn "client table has no #{name}"; next)
  key = name.downcase.tr(" ", "_")
  next if have.include?(key)
  added << { "key" => key, "name" => name, "client2018AnimalId" => nil, "client2020AnimalId" => info[:id], "skin" => info[:skin], "colour" => info[:col],
             "biomes" => biomes, "xp" => { "min" => lo, "max" => hi }, "eaterTiers" => { "min" => tmin, "max" => tmax },
             "behaviour" => beh, "flees" => !beh.start_with?("follows"), "speed" => nil, "fleeRadius" => nil, "hp" => nil,
             "sources" => ["2020-client-animal-table"], "assumed" => %w[biomes xp eaterTiers behaviour] }
end
if ARGV.include?("--check")
  puts "would add #{added.size}: #{added.map { |a| "#{a['name']}(#{a['client2020AnimalId']})" }.join(', ')}"
  exit
end
doc["creatures"].concat(added)
File.write(AI_JSON, JSON.pretty_generate(doc) + "\n")

# ---- original art: tiny PNG writer + a round little animal drawn in the client's own colour ----
def png(w, h, px)
  raw = (0...h).map { |y| "\x00".b + px[y * w, w].pack("N*") }.join
  chunk = ->(t, d) { [d.bytesize].pack("N") + t + d + [Zlib.crc32(t + d)].pack("N") }
  "\x89PNG\r\n\x1a\n".b + chunk.("IHDR", [w, h, 8, 6, 0, 0, 0].pack("NNCCCCC")) + chunk.("IDAT", Zlib.deflate(raw)) + chunk.("IEND", "")
end

def draw(col, frame, size = 128)
  r, g, b = col.sub("#", "").scan(/../).map(&:hex)
  px = Array.new(size * size, 0)
  put = ->(x, y, rgba) { px[y * size + x] = rgba if x >= 0 && y >= 0 && x < size && y < size }
  ell = lambda do |cx, cy, rx, ry, c|
    ((cy - ry).floor..(cy + ry).ceil).each { |y| ((cx - rx).floor..(cx + rx).ceil).each { |x| put.(x, y, c) if ((x - cx) / rx.to_f)**2 + ((y - cy) / ry.to_f)**2 <= 1 } }
  end
  rgba = ->(rr, gg, bb) { (rr.clamp(0, 255) << 24) | (gg.clamp(0, 255) << 16) | (bb.clamp(0, 255) << 8) | 255 }
  edge, body, light, dark = rgba.(r - 70, g - 70, b - 70), rgba.(r, g, b), rgba.(r + 28, g + 28, b + 28), rgba.(25, 25, 25)
  step = [0, 5, 0, -5][frame % 4]                                   # walk cycle: legs swing, body bobs
  ell.(size * 0.30, size * 0.78 + step, 9, 6, edge); ell.(size * 0.62, size * 0.78 - step, 9, 6, edge)
  ell.(size * 0.45, size * 0.50 + (frame.odd? ? 1 : 0), 44, 30, edge); ell.(size * 0.45, size * 0.50 + (frame.odd? ? 1 : 0), 41, 27, body)
  ell.(size * 0.78, size * 0.38, 20, 17, edge); ell.(size * 0.78, size * 0.38, 17, 14, light)
  ell.(size * 0.84, size * 0.34, 4, 4, rgba.(255, 255, 255)); ell.(size * 0.85, size * 0.35, 2, 2, dark)
  png(size, size, px)
end

added.each do |a|
  dir = File.join(ART, a["key"]); FileUtils.mkdir_p(dir)
  File.binwrite(File.join(dir, "portrait.png"), draw(a["colour"] || "#888888", 0))
  4.times { |f| File.binwrite(File.join(dir, "frame#{f}.png"), draw(a["colour"] || "#888888", f)) }
end
puts "added #{added.size} AI creatures: #{added.map { |a| "#{a['name']}(#{a['client2020AnimalId']})" }.join(', ')}"
puts "art: #{added.size * 5} original PNGs under client/original-art/ai/"
