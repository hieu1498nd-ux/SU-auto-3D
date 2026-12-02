# frozen_string_literal: true

require 'base64'
require 'open3'
require 'tmpdir'

module Auto3DVN
  module RasterLoader
    MIME_MAP = {
      '.png' => 'image/png',
      '.jpg' => 'image/jpeg',
      '.jpeg' => 'image/jpeg',
      '.bmp' => 'image/bmp',
      '.webp' => 'image/webp'
    }.freeze

    MAX_IMAGE_BYTES = 25 * 1024 * 1024 # 25 MB safety cap for HtmlDialog base64 transfer

    def self.load_file(path, page_index: 0)
      return { ok: false, error: 'Đường dẫn file không hợp lệ.' } if path.nil? || path.empty?
      return { ok: false, error: "Không tìm thấy file: #{path}" } unless File.exist?(path)

      ext = File.extname(path).downcase
      if ext == '.pdf'
        render_pdf_page(path, page_index.to_i)
      elsif MIME_MAP.key?(ext)
        load_image_file(path, MIME_MAP[ext])
      else
        {
          ok: false,
          error: "Định dạng \"#{ext}\" chưa hỗ trợ. Hãy chọn file PDF, PNG, JPG, JPEG, BMP hoặc WEBP."
        }
      end
    end

    def self.load_image_file(path, mime)
      size = File.size(path)
      if size > MAX_IMAGE_BYTES
        return {
          ok: false,
          error: "Ảnh quá lớn (#{(size / 1_048_576.0).round(1)} MB, giới hạn 25 MB). Hãy giảm độ phân giải trước khi nhập."
        }
      end

      b64 = Base64.strict_encode64(File.binread(path))
      {
        ok: true,
        kind: 'image',
        file_name: File.basename(path),
        source_path: path,
        image_path: path,
        page_index: 0,
        page_count: 1,
        pdf_width_mm: nil,
        pdf_height_mm: nil,
        data_url: "data:#{mime};base64,#{b64}"
      }
    rescue StandardError => e
      { ok: false, error: "Không đọc được file ảnh: #{e.message}" }
    end

    def self.render_pdf_page(pdf_path, page_index)
      unless Sketchup.platform == :platform_win
        return {
          ok: false,
          error: 'Đọc trực tiếp file PDF hiện hỗ trợ trên Windows 10/11 (Windows.Data.Pdf). Hãy xuất trang PDF sang PNG/JPG để nhập.'
        }
      end

      script = File.join(__dir__, 'scripts', 'render_pdf.ps1')
      return { ok: false, error: 'Thiếu script render_pdf.ps1 trong thư mục plugin.' } unless File.exist?(script)

      out_png = File.join(Dir.tmpdir, "auto3d_vn_pdf_p#{page_index}.png")
      pdf_b64 = Base64.strict_encode64(pdf_path.encode('UTF-8'))
      out_b64 = Base64.strict_encode64(out_png.encode('UTF-8'))

      cmd = [
        'powershell.exe',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy', 'Bypass',
        '-File', script,
        '-PdfPathB64', pdf_b64,
        '-OutPngB64', out_b64,
        '-PageIndex', page_index.to_s,
        '-MaxDim', '1800'
      ]

      stdout, stderr, status = Open3.capture3(*cmd)
      ok_line = stdout.to_s.lines.map(&:strip).find { |l| l.start_with?('OK|') }

      unless status.success? && ok_line && File.exist?(out_png)
        detail = stderr.to_s.strip
        detail = stdout.to_s.strip if detail.empty?
        detail = detail.lines.first.to_s.strip
        return {
          ok: false,
          error: "Không thể đọc file PDF \"#{File.basename(pdf_path)}\"#{detail.empty? ? '' : ": #{detail}"}. Nếu PDF có mật khẩu, hãy mở khóa hoặc xuất sang ảnh PNG."
        }
      end

      _, page_count, rendered_page, _w, _h, pdf_w_mm, pdf_h_mm = ok_line.split('|')
      b64 = Base64.strict_encode64(File.binread(out_png))

      {
        ok: true,
        kind: 'pdf',
        file_name: File.basename(pdf_path),
        source_path: pdf_path,
        image_path: out_png,
        page_index: rendered_page.to_i,
        page_count: page_count.to_i,
        pdf_width_mm: pdf_w_mm.to_f,
        pdf_height_mm: pdf_h_mm.to_f,
        data_url: "data:image/png;base64,#{b64}"
      }
    rescue StandardError => e
      { ok: false, error: "Lỗi xử lý PDF: #{e.message}" }
    end
  end
end
