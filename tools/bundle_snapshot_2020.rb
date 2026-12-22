#!/usr/bin/env ruby
# frozen_string_literal: true
# Builds a self-contained 2020 client with every asset this repository holds copied in as real files (no symlinks),
# so the folder can be served, zipped or deployed as it is. original/ is only read.
#   ruby tools/bundle_snapshot_2020.rb                  # -> build/snapshot-2020-full
#   ruby tools/bundle_snapshot_2020.rb --fetch          # first download the live art (tools/fetch_live_art.rb), then bundle it
#   ruby tools/bundle_snapshot_2020.rb --from DIR       # add a folder of your own assets (repeatable, wins over the others)
# Base: client/public (client/build.py: the 2020 page + patched client.js). For each image/audio path client.js names
# and the base lacks, the first hit wins:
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

opts = { out: "build/snapshot-2020-full", from: [], fetch: false }
OptionParser.new do |o|
  o.on("--out DIR") { |v| opts[:out] = v }
  o.on("--from DIR") { |v| opts[:from] << v }
  o.on("--fetch") { opts[:fetch] = true }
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

system("python3", "-I", ROOT.join("client/build.py").to_s) or abort("client/build.py failed")
FileUtils.rm_rf(out)
FileUtils.mkdir_p(out.dirname)
FileUtils.cp_r(ROOT.join("client/public"), out)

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
           "missing" => missing, "assets_per_pool" => counts, "files" => placed }
out.join("BUNDLE.json").write(JSON.pretty_generate(report))
puts "#{out}: #{refs.size} referenced paths, #{placed.size} filled (#{report['placed_by_name_only']} by name only), " \
     "#{missing.size} still missing; assets per pool: #{counts}"
