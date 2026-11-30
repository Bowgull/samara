// Sheet 125's check: what the Mac itself says is Now Playing (MediaRemote, as the menu bar's Now Playing reads it).
import Foundation
let url = NSURL(fileURLWithPath: "/System/Library/PrivateFrameworks/MediaRemote.framework")
guard let bundle = CFBundleCreate(kCFAllocatorDefault, url), let p = CFBundleGetFunctionPointerForName(bundle, "MRMediaRemoteGetNowPlayingInfo" as CFString) else { print("no MediaRemote"); exit(1) }
typealias Get = @convention(c) (DispatchQueue, @escaping ([String: Any]) -> Void) -> Void
let get = unsafeBitCast(p, to: Get.self)
get(DispatchQueue.main) { info in
  print("title=\(info["kMRMediaRemoteNowPlayingInfoTitle"] ?? "none") artist=\(info["kMRMediaRemoteNowPlayingInfoArtist"] ?? "none") rate=\(info["kMRMediaRemoteNowPlayingInfoPlaybackRate"] ?? "?")")
  exit(0)
}
RunLoop.main.run(until: Date().addingTimeInterval(8))
print("no answer")
