#!/usr/bin/env ruby
# frozen_string_literal: true
# Integrates the fetched live mope.io assets (site + shop skins) with the Dec-2020 snapshot and its deobfuscated client.js.
#   ruby tools/integrate_assets_2020.rb [--out build/client-2020] [--check]
# Builds a runnable tree OUTSIDE original/ made only of symlinks (no asset bytes are copied or converted):
#   <out>/index.html, client.js ...      -> the untouched 2020 snapshot files
#   <out>/<path client.js requests>      -> fetched live/store-art file with the same file name (when the snapshot lacks it)
#   <out>/assets/shop/skins/<item>.webp  -> fetched shop art for every skin in shared/data/store.json
#   <out>/shop/skins.json                -> shop skin manifest (id, animal, rarity, price, art URL)
#   <out>/client.readable.annotated.js   -> the deobfuscated client with a header mapping every asset reference to its source
#   <out>/INTEGRATION.json               -> full report
require "json"
require "fileutils"
require "digest"
require "optparse"
require "pathname"
require "uri"

ROOT = Pathname.new(__dir__).parent.realpath
opts = { out: "build/client-2020", check: false }
OptionParser.new do |o|
  o.on("--out DIR") { |v| opts[:out] = v }
  o.on("--check") { opts[:check] = true }
end.parse!
OUT = ROOT.join(opts[:out])
SNAP = ROOT.join("original/untouched-2020-snapshot")
POOLS = { "live" => ROOT.join("reference/modern-live-20261219/site"), "store-art" => ROOT.join("client/store-art") }.freeze
ASSET_RE = /\.(png|webp|svg|jpe?g|gif|mp3|ogg)\z/i

def files_under(dir)
  return [] unless dir.directory?
  Dir.glob("**/*", File::FNM_DOTMATCH, base: dir.to_s).reject { |f| File.directory?(dir.join(f)) }.sort
end

def key(path) = File.basename(path).sub(/\.\w+\z/, "").downcase.gsub(/[^a-z0-9]/, "")

def snapshot_hashes
  JSON.parse(File.read(SNAP.join("MANIFEST.json"), encoding: "UTF-8")).to_h { |e| [e["path"], e["sha256"]] }
end

if opts[:check]
  bad = snapshot_hashes.reject { |p, h| SNAP.join(p).file? && Digest::SHA256.file(SNAP.join(p)).hexdigest == h }
  abort "original snapshot modified/missing: #{bad.keys.first(5)}" unless bad.empty?
  dangling = OUT.exist? ? Dir.glob("**/*", base: OUT.to_s).select { |f| File.symlink?(OUT.join(f)) && !File.exist?(OUT.join(f)) } : ["(no build)"]
  abort "dangling links: #{dangling.first(5)}" unless dangling.empty?
  puts "ok: snapshot intact (#{snapshot_hashes.size} files hashed), #{Dir.glob('**/*', base: OUT.to_s).size} entries, no dangling links"
  exit
end

# 1. asset references inside the deobfuscated client (path => [line numbers])
readable = ROOT.join("reference/2020-client-decoded/client.readable.js")
refs = Hash.new { |h, k| h[k] = [] }
File.foreach(readable, encoding: "UTF-8").with_index(1) do |l, i|
  l.scan(/"([^"\n]{2,140}\.(?:png|jpg|jpeg|svg|mp3|ogg|webp|gif))"/i) { |m| refs[m[0].sub(%r{\A\.?/}, "")] << i }
end

# 2. indexes
snap_files = files_under(SNAP)
snap_set = snap_files.to_set
by_key = Hash.new { |h, k| h[k] = [] }
POOLS.each do |kind, dir|
  files_under(dir).grep(ASSET_RE).each { |f| by_key[key(f)] << { kind: kind, path: dir.join(f), rel: "#{kind}/#{f}" } }
end

ORIGINAL_ART = ROOT.join("client/original-art")
FileUtils.rm_rf(OUT)
FileUtils.mkdir_p(OUT)
link = lambda do |dest_rel, target|
  dest = OUT.join(dest_rel)
  FileUtils.mkdir_p(dest.dirname)
  File.symlink(target.to_s, dest) unless dest.exist? || dest.symlink?
end

# 3. the snapshot, file for file
snap_files.each { |f| link.call(f, SNAP.join(f)) unless f == "MANIFEST.json" }

# 4. client references the snapshot lacks -> fetched files with the same name
placed = {}
missing = []
refs.each do |ref, lines|
  next if snap_set.include?(ref) || snap_set.include?("assets/s/1/#{ref}")
  orig = ORIGINAL_ART.join(ref)   # our own drawn art (tools/make_desert_food_art.py) wins over a name-only match
  if orig.file?
    link.call(ref, orig)
    placed[ref] = { "served_at" => ref, "from" => "original-art/#{ref}", "alternatives" => 0, "lines" => lines.first(5) }
    next
  end
  cand = by_key[key(ref)].first
  if cand
    dest = ref.start_with?("skins/") ? "assets/s/1/#{ref}" : ref
    link.call(dest, cand[:path])
    placed[ref] = { "served_at" => dest, "from" => cand[:rel], "alternatives" => by_key[key(ref)].size - 1, "lines" => lines.first(5) }
  else
    missing << ref
  end
end

# 4a. our own drawn art (paths are assembled at runtime by the client, so they never show up in the static reference scan)
original_files = ORIGINAL_ART.directory? ? files_under(ORIGINAL_ART) : []
original_files.each { |f| link.call(f, ORIGINAL_ART.join(f)); link.call("assets/s/1/#{f}", ORIGINAL_ART.join(f)) }   # the client asks for assets/s/<season>/<path>

# 4b. every fetched live/store-art file stays reachable at its own path (<out>/live/..., <out>/store-art/...) next to the snapshot
pool_links = POOLS.to_h do |kind, dir|
  fs = files_under(dir)
  fs.each { |f| link.call("#{kind}/#{f}", dir.join(f)) }
  [kind, fs.size]
end
catalogue = ROOT.join("reference/live-art-catalogue/catalogue.json")
cat = catalogue.file? ? JSON.parse(File.read(catalogue, encoding: "UTF-8"))["assets"].select { |a| a["exists"] } : []
local = POOLS["live"]
not_local = cat.map { |a| URI(a["url"]).path.sub(%r{\A/}, "") }.reject { |rel| local.join(rel).file? }

# 5. every shop skin
store = JSON.parse(File.read(ROOT.join("shared/data/store.json"), encoding: "UTF-8"))
skin_rows = store["skins"].map do |s|
  art = %w[webp png].map { |e| POOLS["store-art"].join("skins/#{s['id']}.#{e}") }.find(&:file?)
  link.call("assets/shop/skins/#{s['id']}#{art.extname}", art) if art
  { "id" => s["id"], "animal" => s["animal"], "animal2020" => s["animal2020"], "rarity" => s["rarity"], "price" => s["price"], "currency" => s["currency"],
    "art" => art && "assets/shop/skins/#{s['id']}#{art.extname}" }
end
FileUtils.mkdir_p(OUT.join("shop"))
File.write(OUT.join("shop/skins.json"), JSON.pretty_generate(skin_rows))

# 6. annotated deobfuscated client (the real client.js stays untouched and is linked above)
header = +"/* Asset map generated by tools/integrate_assets_2020.rb. Reference => served-at (source), or MISSING.\n"
refs.sort.each do |ref, lines|
  header << " * #{ref} (line #{lines.first}) => " << (placed[ref] ? "#{placed[ref]['served_at']} (#{placed[ref]['from']})" : (missing.include?(ref) ? "MISSING" : "snapshot")) << "\n"
end
header << " */\n"
File.write(OUT.join("client.readable.annotated.js"), header + File.read(readable, encoding: "UTF-8"))

report = { "generated_by" => "tools/integrate_assets_2020.rb", "client_references" => refs.size, "in_snapshot" => refs.size - placed.size - missing.size,
           "linked_from_fetched_assets" => placed.size, "missing" => missing.sort, "shop_skins" => skin_rows.size, "shop_skins_with_art" => skin_rows.count { |r| r["art"] },
           "placed" => placed, "pool_files_linked" => pool_links, "original_art_files" => original_files.size, "catalogued_live_assets" => cat.size, "catalogued_but_not_fetched" => not_local.size }
File.write(OUT.join("INTEGRATION.json"), JSON.pretty_generate(report))
puts "#{OUT.relative_path_from(ROOT)}: refs=#{refs.size} snapshot=#{report['in_snapshot']} linked=#{placed.size} missing=#{missing.size} skins=#{report['shop_skins_with_art']}/#{skin_rows.size} pools=#{pool_links} catalogued_not_fetched=#{not_local.size}"
