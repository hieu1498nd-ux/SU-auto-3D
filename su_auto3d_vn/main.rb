# frozen_string_literal: true

require 'json'
require_relative 'scanner'
require_relative 'builder'
require_relative 'raster_loader'

module Auto3DVN
  module Main
    DIALOG_TITLE = 'Dựng 3D từ 2D — Auto3D VN'
    PREF_KEY = 'Auto3DVN_MainDialog_v1'

    @dialog = nil

    def self.show_dialog
      if @dialog && @dialog.visible?
        @dialog.bring_to_front
        push_scan_state('auto')
        return
      end

      @dialog = UI::HtmlDialog.new(
        dialog_title: DIALOG_TITLE,
        preferences_key: PREF_KEY,
        scrollable: true,
        resizable: true,
        width: 470,
        height: 680,
        min_width: 380,
        min_height: 480,
        style: UI::HtmlDialog::STYLE_DIALOG
      )

      html_path = File.join(__dir__, 'ui', 'dialog.html')
      @dialog.set_file(html_path)
      wire_callbacks(@dialog)
      @dialog.show
    end

    def self.wire_callbacks(dialog)
      dialog.add_action_callback('ready') do |_ctx|
        push_scan_state('auto')
      end

      dialog.add_action_callback('scan') do |_ctx, scope|
        push_scan_state(scope.to_s.empty? ? 'auto' : scope.to_s)
      end

      dialog.add_action_callback('import_cad') do |_ctx|
        handle_import_cad
      end

      dialog.add_action_callback('build_3d') do |_ctx, json_payload|
        handle_build_3d(json_payload)
      end

      dialog.add_action_callback('undo_last') do |_ctx|
        handle_undo
      end

      dialog.add_action_callback('open_raster') do |_ctx|
        handle_open_raster
      end

      dialog.add_action_callback('load_pdf_page') do |_ctx, json_payload|
        handle_load_pdf_page(json_payload)
      end

      dialog.add_action_callback('build_from_raster') do |_ctx, json_payload|
        handle_build_from_raster(json_payload)
      end
    end

    def self.push_scan_state(scope)
      model = Sketchup.active_model
      result = Scanner.scan(model, scope: scope)
      send_to_ui('onScanResult', result)
    end

    def self.handle_import_cad
      model = Sketchup.active_model
      unless model
        send_to_ui('onActionFeedback', { ok: false, error: 'Chưa mở file SketchUp nào để nhập bản vẽ 2D.' })
        return
      end

      path = UI.openpanel('Chọn file bản vẽ 2D (DWG / DXF)', '', 'Bản vẽ CAD 2D|*.dwg;*.dxf||')
      return if path.nil? || path.empty?

      before = model.active_entities.to_a
      imported_ok =
        begin
          model.import(path, { show_summary: false })
        rescue ArgumentError
          model.import(path, false)
        end

      unless imported_ok
        send_to_ui('onActionFeedback', {
          ok: false,
          error: "Không thể nhập file \"#{File.basename(path)}\". Kiểm tra định dạng DWG/DXF hợp lệ hoặc lưu file CAD về đời 2018 trở xuống."
        })
        return
      end

      added = model.active_entities.to_a - before
      unless added.empty?
        model.selection.clear
        model.selection.add(added)
        model.active_view.zoom(added)
      end

      scan_res = Scanner.scan(model, scope: added.empty? ? 'model' : 'selection')
      scan_res[:notice] = "Đã nhập \"#{File.basename(path)}\" (#{scan_res[:total_edges]} nét, #{scan_res[:layers].length} Tag)."
      send_to_ui('onScanResult', scan_res)
    rescue StandardError => e
      send_to_ui('onActionFeedback', { ok: false, error: "Lỗi khi nhập file CAD: #{e.message}" })
    end

    def self.handle_build_3d(json_payload)
      model = Sketchup.active_model
      config = JSON.parse(json_payload.to_s)
      result = Builder.build(model, config)
      send_to_ui('onBuildResult', result)
    rescue JSON::ParserError
      send_to_ui('onBuildResult', { ok: false, error: 'Dữ liệu cấu hình không hợp lệ.' })
    rescue StandardError => e
      send_to_ui('onBuildResult', { ok: false, error: "Lỗi khi dựng 3D: #{e.message}" })
    end

    def self.handle_undo
      model = Sketchup.active_model
      unless model
        send_to_ui('onActionFeedback', { ok: false, error: 'Chưa mở file SketchUp nào.' })
        return
      end

      Sketchup.undo
      send_to_ui('onActionFeedback', { ok: true, notice: 'Đã hoàn tác thao tác vừa rồi trong SketchUp.' })
    end

    def self.handle_open_raster
      path = UI.openpanel(
        'Chọn file bản vẽ 2D (PDF hoặc Ảnh)',
        '',
        'Bản vẽ PDF / Ảnh|*.pdf;*.png;*.jpg;*.jpeg;*.bmp;*.webp|File PDF|*.pdf|Ảnh PNG/JPEG|*.png;*.jpg;*.jpeg;*.bmp;*.webp||'
      )
      return if path.nil? || path.empty?

      result = RasterLoader.load_file(path, page_index: 0)
      send_to_ui('onRasterLoaded', result)
    rescue StandardError => e
      send_to_ui('onRasterLoaded', { ok: false, error: "Không mở được file: #{e.message}" })
    end

    def self.handle_load_pdf_page(json_payload)
      req = JSON.parse(json_payload.to_s)
      result = RasterLoader.load_file(req['source_path'].to_s, page_index: req['page_index'].to_i)
      send_to_ui('onRasterLoaded', result)
    rescue StandardError => e
      send_to_ui('onRasterLoaded', { ok: false, error: "Không chuyển được trang PDF: #{e.message}" })
    end

    def self.handle_build_from_raster(json_payload)
      model = Sketchup.active_model
      config = JSON.parse(json_payload.to_s)
      result = Builder.build_from_polygons(model, config)
      send_to_ui('onBuildResult', result)
    rescue JSON::ParserError
      send_to_ui('onBuildResult', { ok: false, error: 'Dữ liệu hình học từ ảnh/PDF không hợp lệ.' })
    rescue StandardError => e
      send_to_ui('onBuildResult', { ok: false, error: "Lỗi khi dựng 3D từ ảnh/PDF: #{e.message}" })
    end

    def self.send_to_ui(fn_name, payload)
      return unless @dialog && @dialog.visible?

      json = JSON.generate(payload)
      @dialog.execute_script("window.Auto3D && window.Auto3D.#{fn_name}(#{json});")
    end

    unless file_loaded?(__FILE__)
      cmd = UI::Command.new('Dựng 3D từ 2D') { show_dialog }
      cmd.tooltip = 'Dựng khối 3D tự động từ bản vẽ 2D (DWG/DXF hoặc nét 2D)'
      cmd.status_bar_text = 'Mở bảng Dựng 3D từ 2D theo Tag/Layer'

      icon_svg = File.join(__dir__, 'icons', 'icon.svg')
      if File.exist?(icon_svg)
        cmd.small_icon = icon_svg
        cmd.large_icon = icon_svg
      end

      menu = UI.menu('Extensions')
      menu.add_item(cmd)

      toolbar = UI::Toolbar.new('Auto3D VN')
      toolbar.add_item(cmd)
      toolbar.restore

      file_loaded(__FILE__)
    end
  end
end
