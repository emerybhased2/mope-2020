#!/usr/bin/env ruby
# frozen_string_literal: true
# Builds a self-contained 2020 client with every asset this repository holds copied in as real files (no symlinks),
# so the folder can be served, zipped or deployed as it is. original/ is only read.
#   ruby tools/bundle_snapshot_2020.rb                  # -> build/snapshot-2020-full
#   ruby tools/bundle_snapshot_2020.rb --fetch          # first download the live art (tools/fetch_live_art.rb), then bundle it
#   ruby tools/bundle_snapshot_2020.rb --from DIR       # add a folder of your own assets (repeatable, wins over the others)
#   ruby tools/bundle_snapshot_2020.rb --client 2018    # base on client/public (patched 2018 client) instead
# Base: the Dec-2020 snapshot with its own client.js. That client only runs on a *.mope.io name and needs the
# 2020-protocol server (server/src/p2020). For each image/audio path the 2020 client names and the base lacks,
# the first hit wins:
#   1. the same relative path in --from, client/original-art, the fetched files or client/store-art
#   2. a file with the same name, but never for numbered frames (0.png, 1.png ...), whose name says nothing about them
# Everything else is kept under extra/<pool>/ and listed, with the report, in BUNDLE.json.
# A .webp placed at a .png path is not converted: browsers detect the real image type from the bytes.
require "json"
require "fileutils"
require "optparse"
require "pathname"

ROOT = Pathname.new(__dir__).parent.realpath
ASSET_RE = /\.(png|webp|svg|jpe?g|gif|mp3|ogg)\z/i
SEASON = "assets/s/1" # the client asks for most art under assets/s/<season>/

opts = { out: "build/snapshot-2020-full", from: [], fetch: false, client: "2020" }
OptionParser.new do |o|
  o.on("--out DIR") { |v| opts[:out] = v }
  o.on("--from DIR") { |v| opts[:from] << v }
  o.on("--fetch") { opts[:fetch] = true }
  o.on("--client YEAR", %w[2020 2018]) { |v| opts[:client] = v }
end.parse!

# The output is deleted and rebuilt, so it must be a folder under build/.
out = Pathname.new(File.expand_path(opts[:out], ROOT))
abort "--out must be a folder inside #{ROOT}/build" unless out.to_s.start_with?("#{ROOT}/build/")

def files_under(dir)
  return [] unless dir.directory?
  Dir.glob("**/*", base: dir.to_s).select { |f| dir.join(f).file? && !dir.join(f).symlink? }.sort
end

fetched = ROOT.join("build/live-art")
if opts[:fetch]
  system("ruby", ROOT.join("tools/fetch_live_art.rb").to_s, "--probe", "--download", fetched.to_s,
         "--out", "build/live-art-catalogue") or abort("fetch failed")
end

pools = opts[:from].each_with_index.to_h do |d, i|
  dir = Pathname.new(d).expand_path
  abort "not a folder: #{d}" unless dir.directory?
  ["from#{i + 1}", dir]
end
pools.merge!(
  "original-art" => ROOT.join("client/original-art"),
  "fetched" => fetched.join("mope.io"),
  "live-20261219" => ROOT.join("reference/modern-live-20261219/site"),
  "store-art" => ROOT.join("client/store-art")
)

FileUtils.rm_rf(out)
FileUtils.mkdir_p(out.dirname)
if opts[:client] == "2018"
  system("python3", "-I", ROOT.join("client/build.py").to_s) or abort("client/build.py failed")
  FileUtils.cp_r(ROOT.join("client/public"), out)
else
  FileUtils.cp_r(ROOT.join("original/untouched-2020-snapshot"), out)
  FileUtils.rm_f(out.join("MANIFEST.json"))
end

exact = {}                              # relative path => [pool, file]
by_name = Hash.new { |h, k| h[k] = [] } # normalised file name => [[pool, file]]
assets = []                             # [pool, relative path, file]
pools.each do |pool, dir|
  files_under(dir).grep(ASSET_RE).each do |rel|
    file = dir.join(rel)
    assets << [pool, rel, file]
    exact[rel] ||= [pool, file]
    name = File.basename(rel, ".*").downcase.gsub(/[^a-z0-9]/, "")
    by_name[name] << [pool, file] unless name.match?(/\A\d*\z/)
  end
end

place = lambda do |rel, file|
  dest = out.join(rel)
  next if dest.exist?
  FileUtils.mkdir_p(dest.dirname)
  FileUtils.cp(file, dest)
end

client = ROOT.join("reference/2020-client-decoded/client.readable.js").read(encoding: "UTF-8")
refs = client.scan(/"([^"\n]{2,140}\.(?:png|jpe?g|svg|mp3|ogg|webp|gif))"/i).flatten
             .map { |r| r.sub(%r{\A\.?/}, "") }
             .reject { |r| r.include?("//") || r.split("/").include?("..") || r.start_with?(".") }
             .uniq.sort

placed = {}
missing = []
refs.each do |ref|
  next if out.join(ref).file? || out.join(SEASON, ref).file?
  hit = exact[ref]
  how = "path"
  unless hit
    name = File.basename(ref, ".*").downcase.gsub(/[^a-z0-9]/, "")
    hit = by_name.fetch(name, []).first
    how = "name"
  end
  next missing << ref unless hit
  pool, file = hit
  place.call(ref, file)
  place.call("#{SEASON}/#{ref}", file)
  placed[ref] = { "pool" => pool, "file" => file.to_s.delete_prefix("#{ROOT}/"), "match" => how }
end

# Animal body sprites: their paths are built at run time, so they come from a recorded list. The fetched body.webp
# (or the store art) has the same top-down layout as the 2020 sprite. Separate parts (tails, stingers) have no source.
ALIASES = { "croc" => "crocodile", "rhino" => "rhinoceros", "hippo" => "hippopotamus", "duckling" => "baby_duck",
            "jellyfish_body" => "jellyfish", "killerwhale" => "orca", "sabertooth" => "sabertooth_tiger",
            "boaconstrictor" => "boa", "scorpion" => "giant_scorpion", "arctic/bear" => "polar_bear",
            "dinomonster1" => "dino_monster", "dinomonster2" => "dino_monster" }.freeze
norm = ->(s) { s.downcase.gsub(/[^a-z0-9]/, "") }
bodies = {}
assets.each do |_, rel, file| # earlier pools win: fetched before store-art
  if (m = rel.match(%r{(?:\A|/)animals/(?:[^/]+/([^/]+)/body|([^/]+))\.webp\z}))
    bodies[norm.call(m[1] || m[2])] ||= file
  end
end
sprites = ROOT.join("client/runtime-sprites-2020.txt").readlines(chomp: true).reject { |l| l.empty? || l.start_with?("#") }
sprites_filled = sprites.count do |path|
  stem = File.basename(path, ".png")
  file = bodies[norm.call(ALIASES["#{path.split('/')[1]}/#{stem}"] || ALIASES[stem] || stem)]
  place.call("#{SEASON}/#{path}", file) if file
  file
end

# Paths the client assembles at run time never appear in the scan above, so copy whole trees to where it looks for them.
assets.each do |pool, rel, file|
  if pool == "original-art" || pool.start_with?("from")
    place.call(rel, file)
    place.call("#{SEASON}/#{rel}", file)
  elsif pool == "fetched" || pool == "live-20261219"
    place.call(rel, file)
  end
  place.call("extra/#{pool}/#{rel}", file)
end

counts = assets.group_by(&:first).transform_values(&:size)
report = { "client_references" => refs.size, "placed" => placed.size, "placed_by_name_only" => placed.values.count { |v| v["match"] == "name" },
           "missing" => missing, "runtime_sprites" => sprites.size, "runtime_sprites_filled" => sprites_filled, "assets_per_pool" => counts, "files" => placed }
out.join("BUNDLE.json").write(JSON.pretty_generate(report))
puts "#{out}: #{refs.size} referenced paths, #{placed.size} filled (#{report['placed_by_name_only']} by name only), " \
     "#{missing.size} still missing; #{sprites_filled}/#{sprites.size} run-time sprites; assets per pool: #{counts}"
