#!/usr/bin/env ruby
# frozen_string_literal: true
# Imports image files YOU supply (a folder you saved yourself) into client/original-art/ at the paths the 2020 client requests,
# so they replace the generated placeholders. Nothing is downloaded here.
#   ruby tools/import_art.rb DIR [--dry-run] [--no-link] [--prefix img/fire]
# Matching, in order, for every png/webp/jpg under DIR:
#   1. relative path (or any path suffix) equals a path the client requests / that already exists under client/original-art  -> that path
#   2. relative path starts with a known client top folder (img/, skins/, fireball/, ...) or matches a dynamic pattern (img/fireball/<n>/<0-4>.png, img/fire/<n>/<k>.png) -> kept as is
#   3. the bare file name is requested by exactly one client path -> that path
#   --prefix P  puts anything still unmatched under P/ (e.g. --prefix img/fire for a loose folder of fire frames)
# Then re-runs tools/integrate_assets_2020.rb (unless --no-link). Every import is recorded in client/original-art/IMPORTED.json.
require "json"
require "fileutils"
require "digest"
require "optparse"
require "pathname"

ROOT = Pathname.new(__dir__).parent.realpath
ART = ROOT.join("client/original-art")
CLIENT = ROOT.join("reference/2020-client-decoded/client.readable.js")
opts = { dry: false, link: true, prefix: nil }
parser = OptionParser.new do |o|
  o.banner = "usage: ruby tools/import_art.rb DIR [--dry-run] [--no-link] [--prefix P]"
  o.on("--dry-run") { opts[:dry] = true }
  o.on("--no-link") { opts[:link] = false }
  o.on("--prefix P") { |v| opts[:prefix] = v.sub(%r{^/+}, "").sub(%r{/+$}, "") }
end
parser.parse!
src = ARGV.shift or (puts parser.help; exit 1)
src = Pathname.new(src).expand_path
abort "not a folder: #{src}" unless src.directory?

EXT = %w[.png .webp .jpg .jpeg].freeze
# paths the client asks for: every string literal that looks like an image path, plus what is already placed
requested = Set.new
if CLIENT.exist?
  CLIENT.read(encoding: "UTF-8").scrub.scan(/"([A-Za-z0-9_\-\/\.]+\.(?:png|webp|jpg))"/) { |m| requested << m[0].sub(%r{^/}, "") }
end
Dir.glob(ART.join("**/*").to_s).each { |f| requested << Pathname.new(f).relative_path_from(ART).to_s if File.file?(f) }
by_base = requested.group_by { |p| File.basename(p).downcase }
TOP = (requested.map { |p| p.split("/").first if p.include?("/") }.compact.uniq + %w[img skins fireball fire audio]).uniq
DYNAMIC = [%r{\Aimg/fireball/\d+/\d+\.png\z}, %r{\Aimg/fire/\d+/\d+\.png\z}, %r{\Askins/.+\.png\z}].freeze

def png_size(path)
  b = File.binread(path, 24)
  return nil unless b && b.bytesize >= 24 && b[0, 8] == "\x89PNG\r\n\x1a\n".b
  b[16, 8].unpack("NN")
end

def classify(rel, requested, by_base)
  rel = rel.sub(%r{^\./}, "")
  return [rel, "exact"] if requested.include?(rel)
  suf = requested.find { |r| rel.end_with?("/" + r) || (r.end_with?("/" + rel) && rel.include?("/")) }
  return [suf, "suffix"] if suf
  return [rel, "layout"] if TOP.include?(rel.split("/").first) && rel.include?("/") || DYNAMIC.any? { |d| d.match?(rel) }
  c = by_base[File.basename(rel).downcase]
  return [c[0], "basename"] if c && c.size == 1
  [nil, c && c.size > 1 ? "ambiguous(#{c.size})" : "unmatched"]
end

report = { "imported" => [], "skipped" => [] }
files = Dir.glob(src.join("**/*").to_s).select { |f| File.file?(f) && EXT.include?(File.extname(f).downcase) }.sort
abort "no image files under #{src}" if files.empty?
files.each do |f|
  rel = Pathname.new(f).relative_path_from(src).to_s
  dest, how = classify(rel, requested, by_base)
  if dest.nil? && opts[:prefix]
    dest, how = "#{opts[:prefix]}/#{File.basename(rel)}", "prefix"
  end
  if dest.nil?
    report["skipped"] << { "file" => rel, "why" => how }
    next
  end
  if File.extname(f).downcase == ".png"
    wh = png_size(f)
    (report["skipped"] << { "file" => rel, "why" => "not a valid PNG" }; next) unless wh
  else
    wh = nil
  end
  unless File.extname(dest).downcase == File.extname(f).downcase
    report["skipped"] << { "file" => rel, "why" => "client requests #{File.extname(dest)}, file is #{File.extname(f)} (convert it first)" }
    next
  end
  target = ART.join(dest)
  replaced = target.exist?
  unless opts[:dry]
    FileUtils.mkdir_p(target.dirname); FileUtils.cp(f, target)
  end
  report["imported"] << { "file" => rel, "to" => dest, "match" => how, "size" => wh, "replaced" => replaced, "sha256" => Digest::SHA256.file(f).hexdigest[0, 16] }
end

puts "#{opts[:dry] ? '[dry run] ' : ''}imported #{report['imported'].size}, skipped #{report['skipped'].size} of #{files.size}"
report["imported"].first(15).each { |r| puts "  #{r['file']} -> #{r['to']} (#{r['match']}#{r['replaced'] ? ', replaced' : ''}#{r['size'] ? ", #{r['size'].join('x')}" : ''})" }
puts "  ... #{report['imported'].size - 15} more" if report["imported"].size > 15
report["skipped"].first(15).each { |r| puts "  SKIP #{r['file']}: #{r['why']}" }
exit if opts[:dry] || report["imported"].empty?

log = ART.join("IMPORTED.json"); old = log.exist? ? JSON.parse(log.read) : []
log.write(JSON.pretty_generate(old + report["imported"].map { |r| r.merge("at" => Time.now.utc.strftime("%F")) }) + "\n")
if opts[:link]
  puts "re-linking the client build ..."
  system("ruby", ROOT.join("tools/integrate_assets_2020.rb").to_s) or warn "integrator failed"
end
