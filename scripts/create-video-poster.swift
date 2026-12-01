import Foundation
import AVFoundation
import AppKit
let input = readLine() ?? ""
let dest = CommandLine.arguments[1]
let group = DispatchGroup(); group.enter()
Task {
 do {
  guard let url = URL(string: input) else { throw NSError(domain:"InvalidURL",code:1) }
  let asset = AVURLAsset(url:url)
  let duration = try await asset.load(.duration).seconds
  let generator = AVAssetImageGenerator(asset: asset)
  generator.appliesPreferredTrackTransform = true
  generator.maximumSize = CGSize(width: 640,height: 640)
  let at = CMTime(seconds: max(0,min(0.5,duration / 4)), preferredTimescale: 600)
  let (image, _) = try await generator.image(at: at)
  let rep = NSBitmapImageRep(cgImage:image)
  guard let bytes = rep.representation(using:.jpeg, properties:[.compressionFactor:0.78]) else { throw NSError(domain:"JPEG",code:1) }
  try bytes.write(to:URL(fileURLWithPath:dest),options:.atomic)
  print(String(format:"%.3f",duration))
 } catch { fputs("No se pudo generar la miniatura\n",stderr); exit(1) }
 group.leave()
}
group.wait()
