import Foundation
import AVFoundation
let fileURL = URL(fileURLWithPath: CommandLine.arguments[1])
let asset = AVURLAsset(url: fileURL)
let group = DispatchGroup(); group.enter()
Task {
 do {
  let duration = try await asset.load(.duration).seconds
  let tracks = try await asset.loadTracks(withMediaType: .video)
  let audios = try await asset.loadTracks(withMediaType: .audio)
  guard let video = tracks.first else { throw NSError(domain:"NoVideo",code:1) }
  let size = try await video.load(.naturalSize); let transform = try await video.load(.preferredTransform)
  let adjusted = size.applying(transform)
  let output: [String: Any] = ["width": abs(adjusted.width), "height": abs(adjusted.height), "duration": duration, "audio": !audios.isEmpty]
  let data = try JSONSerialization.data(withJSONObject: output)
  print(String(data:data,encoding:.utf8)!)
 } catch { fputs("Probe error: \(error)\n", stderr); exit(1) }
 group.leave()
}
group.wait()
