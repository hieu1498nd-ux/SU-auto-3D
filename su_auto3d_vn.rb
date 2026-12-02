# frozen_string_literal: true

require 'sketchup.rb'
require 'extensions.rb'

module Auto3DVN
  EXTENSION_ID = 'su_auto3d_vn'
  EXTENSION_NAME = 'Dựng 3D từ 2D (Auto3D VN)'
  EXTENSION_VERSION = '1.3.0'

  def self.reload_modules
    %w[scanner.rb builder.rb raster_loader.rb main.rb].each do |file|
      path = File.join(__dir__, 'su_auto3d_vn', file)
      load(path) if File.exist?(path)
    end
  end

  if file_loaded?(__FILE__)
    # When user installs a newer .rbz while SketchUp is running, refresh Ruby modules in memory.
    reload_modules
  else
    loader = File.join(__dir__, 'su_auto3d_vn', 'main')
    ext = SketchupExtension.new(EXTENSION_NAME, loader)
    ext.description = 'Tự động dựng khối 3D từ bản vẽ CAD 2D (DWG/DXF, nét 2D) hoặc từ file PDF và ảnh mặt bằng (PNG, JPEG, BMP, WEBP).'
    ext.version = EXTENSION_VERSION
    ext.creator = 'Auto3D VN'
    ext.copyright = '2026'
    Sketchup.register_extension(ext, true)
    file_loaded(__FILE__)
  end
end
