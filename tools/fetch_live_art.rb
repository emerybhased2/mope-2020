#!/usr/bin/env ruby
# frozen_string_literal: true
# Discovers (and, only when asked, downloads) the public art of live mope.io / directory.mope.io: all animal frames, pumpkin
# (Halloween) frames and variants, ability frames and ability images, plus the other referenced assets.
#   ruby tools/fetch_live_art.rb                      # catalogue only: GET the pages/scripts, HEAD the assets, write the catalogue
#   ruby tools/fetch_live_art.rb --download DIR       # also GET each asset into DIR (git-ignored; mind the site's terms)
#   ruby tools/fetch_live_art.rb --only animals,pumpkin,abilities
# Rules: unauthenticated requests only; 401/403/404 are final (never retried); generic user agent; <= 4 requests/second; only mope.io hosts.
require "net/http"
require "uri"
require "json"
require "set"
require "time"
require "fileutils"
require "digest"
require "optparse"
require "pathname"

ROOT = Pathname.new(__dir__).parent.realpath
UA = "mopeio-2020-archive-research/0.1"
HOSTS = %w[mope.io www.mope.io directory.mope.io].freeze
START = %w[https://mope.io/ https://directory.mope.io/].freeze
CLASSES = {
  "pumpkin" => /pumpkin|halloween|spooky|jack-?o/i,
  "abilities" => %r{abilit|/icons/HUD/|dash|climb|dive|ability}i,
  "animals" => %r{/animals?/|/skins?/|frames?/}i
}.freeze
ASSET_EXT = /\.(webp|png|svg|jpe?g|gif|mp3|ogg|json)\b/i

opts = { probe: false, download: nil, only: CLASSES.keys + ["other"], out: "reference/live-art-catalogue" }
OptionParser.new do |o|
  o.on("--download DIR") { |v| opts[:download] = v }
  o.on("--only LIST") { |v| opts[:only] = v.split(",") }
  o.on("--probe") { opts[:probe] = true }
  o.on("--out DIR") { |v| opts[:out] = v }
end.parse!

$last = Time.at(0)
$final = {} # url => status for 401/403/404: never asked twice
def request(method, uri, limit = 3)
  return nil if $final.key?(uri.to_s)
  sleep([0.25 - (Time.now - $last), 0].max)
  $last = Time.now
  Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https", open_timeout: 15, read_timeout: 30) do |h|
    res = h.send_request(method, uri.request_uri, nil, { "User-Agent" => UA, "Accept" => "*/*" })
    $final[uri.to_s] = res.code.to_i if %w[401 403 404].include?(res.code)
    if res.is_a?(Net::HTTPRedirection) && limit.positive?
      nxt = URI.join(uri.to_s, res["location"])
      return HOSTS.include?(nxt.host) ? request(method, nxt, limit - 1) : res
    end
    res
  end
rescue StandardError => e
  warn "#{method} #{uri}: #{e.class}"
  nil
end

def classify(path)
  CLASSES.each { |name, re| return name if path.match?(re) }
  "other"
end

# 1. crawl: pages -> scripts -> asset path strings
queue = START.dup
seen = Set.new
assets = {}      # url => { from: [..] }
statuses = {}
until queue.empty?
  url = queue.shift
  next unless seen.add?(url)
  uri = URI(url)
  next unless HOSTS.include?(uri.host)
  res = request("GET", uri)
  statuses[url] = res ? res.code.to_i : 0
  next unless res.is_a?(Net::HTTPSuccess)
  body = res.body.to_s.dup.force_encoding("UTF-8").scrub
  if res["content-type"].to_s.match?(/html|javascript|json/) || url.end_with?(".js")
    body.scan(%r{["'`(]((?:https?:)?//[\w.-]*mope\.io[^"'`\s)]*|(?:\./|/)?(?:assets|c|packages|api)/[^"'`\s)\\]+)}) do |(ref)|
      next if ref.include?("${") || ref.length > 220
      full = ref.start_with?("//") ? "https:#{ref}" : (ref.start_with?("http") ? ref : URI.join(url, ref.sub(%r{\A\./}, "").then { |r| r.start_with?("/") ? r : "/#{r}" }).to_s)
      begin
        u = URI(full)
      rescue URI::InvalidURIError
        next
      end
      next unless HOSTS.include?(u.host)
      if u.path.match?(ASSET_EXT) && !u.path.end_with?(".js")
        (assets[u.to_s] ||= { "from" => [] })["from"] |= [url]
      elsif u.path.end_with?(".js") || u.path.end_with?(".html") || u.path == "/"
        queue << u.to_s
      end
    end
  end
end

# 1b. seed with URLs a previous fetch of the same site recorded (names built at run time in the scripts are not visible to a static scan)
%w[reference/modern-live-20261219/MANIFEST.json].each do |m|
  f = ROOT.join(m)
  next unless f.file?
  JSON.parse(File.read(f, encoding: "UTF-8")).then { |d| d.is_a?(Hash) ? d.values.flatten : d }.each do |e|
    u = e.is_a?(Hash) ? e["url"] : nil
    (assets[u] ||= { "from" => [m] }) if u && URI(u).path.match?(ASSET_EXT) && !u.end_with?(".js") && HOSTS.include?(URI(u).host)
  rescue URI::InvalidURIError
    next
  end
end

# 1c. --probe: frame names are assembled at run time by the live scripts, so also test the layout seen in the earlier fetch
#     (assets/animals/<biome>/<name>/{body,<name>.ui}.webp) for every animal name this repository knows. 404s are final and logged.
if opts[:probe]
  names = JSON.parse(File.read(ROOT.join("client/store-art/animal-frames.json"), encoding: "UTF-8")).keys
  names.each do |n|
    %w[land ocean arctic desert].each do |b|
      %W[body #{n}.ui].each { |f| (assets["https://mope.io/assets/animals/#{b}/#{n}/#{f}.webp"] ||= { "from" => ["probe"] }) }
    end
  end
end

# 2. classify + probe every asset (HEAD), optionally download
catalogue = []
assets.keys.sort.each do |url|
  uri = URI(url)
  cls = classify(uri.path)
  next unless opts[:only].include?(cls)
  head = request("HEAD", uri)
  row = { "url" => url, "class" => cls, "status" => head ? head.code.to_i : 0, "type" => head && head["content-type"], "bytes" => head && head["content-length"]&.to_i,
          # the site answers unknown paths with its HTML shell (200 text/html): that is NOT an asset
          "exists" => !!(head.is_a?(Net::HTTPSuccess) && !head["content-type"].to_s.start_with?("text/html")), "referenced_by" => assets[url]["from"] }
  if opts[:download] && row["exists"]
    res = request("GET", uri)
    if res.is_a?(Net::HTTPSuccess)
      dest = Pathname.new(opts[:download]).join(uri.host, uri.path.sub(%r{\A/}, ""))
      FileUtils.mkdir_p(dest.dirname)
      File.binwrite(dest, res.body)
      row["saved"] = dest.to_s
      row["sha256"] = Digest::SHA256.hexdigest(res.body)
    end
  end
  catalogue << row
end

out = ROOT.join(opts[:out])
FileUtils.mkdir_p(out)
summary = catalogue.group_by { |r| r["class"] }.transform_values { |rows| { "found" => rows.count { |r| r["exists"] }, "not_found" => rows.count { |r| [401, 403, 404].include?(r["status"]) }, "total" => rows.size } }
File.write(out.join("catalogue.json"), JSON.pretty_generate({ "fetched" => Time.now.utc.iso8601, "pages" => statuses, "summary" => summary, "assets" => catalogue }))
puts JSON.pretty_generate(summary)
puts "pages: #{statuses.map { |u, s| "#{u} #{s}" }.join(', ')}"
