# frozen_string_literal: true

module Auto3DVN
  module Scanner
    UNTAGGED_KEY = 'Layer0'
    UNTAGGED_LABEL = 'Chưa gắn Tag (Untagged)'

    ROLE_DEFAULTS = {
      'wall' => { height_mm: 3200, z0_mm: 0, thickness_mm: 0 },
      'wall_line' => { height_mm: 3200, z0_mm: 0, thickness_mm: 110 },
      'column' => { height_mm: 3200, z0_mm: 0, thickness_mm: 0 },
      'floor' => { height_mm: 150, z0_mm: -150, thickness_mm: 0 },
      'door' => { height_mm: 2200, z0_mm: 0, thickness_mm: 0 },
      'window' => { height_mm: 1400, z0_mm: 900, thickness_mm: 0 },
      'custom' => { height_mm: 1000, z0_mm: 0, thickness_mm: 0 },
      'ignore' => { height_mm: 0, z0_mm: 0, thickness_mm: 0 }
    }.freeze

    # Heuristic classification for common Vietnamese and English CAD layer names.
    def self.guess_role(layer_name)
      key = normalize_name(layer_name)
      return 'ignore' if key.match?(/\b(dim|text|txt|ghi_chu|ghichu|chu|axis|truc|grid|hatch|ky_hieu|kyhieu|defpoints|khung|title|note|leader|center)\b/)
      return 'wall' if key.match?(/(tuong|wall|vach|xay|brick|partition)/)
      return 'column' if key.match?(/(cot|col|column|tru|pillar)/)
      return 'floor' if key.match?(/(san|floor|slab|nen|mai|roof|tran|ceil)/)
      return 'window' if key.match?(/(cua_so|cuaso|win|window|kinh|glass)/)
      return 'door' if key.match?(/(cua|door|cong|gate)/)
      return 'wall' if layer_name == UNTAGGED_KEY

      'custom'
    end

    def self.normalize_name(name)
      str = name.to_s.downcase
      # Fold common Vietnamese diacritics for ASCII regex matching.
      replacements = {
        /[àáạảãâầấậẩẫăằắặẳẵ]/ => 'a',
        /[èéẹẻẽêềếệểễ]/ => 'e',
        /[ìíịỉĩ]/ => 'i',
        /[òóọỏõôồốộổỗơờớợởỡ]/ => 'o',
        /[ùúụủũưừứựửữ]/ => 'u',
        /[ỳýỵỷỹ]/ => 'y',
        /đ/ => 'd',
        /[\s\-\.]+/ => '_'
      }
      replacements.each { |pattern, rep| str = str.gsub(pattern, rep) }
      str
    end

    # Scan either the current selection or all active entities in the model.
    def self.scan(model, scope: 'auto')
      return empty_result('Chưa mở file SketchUp nào.') unless model

      use_selection =
        case scope
        when 'selection' then true
        when 'model' then false
        else !model.selection.empty?
        end

      roots = use_selection ? model.selection.to_a : model.active_entities.to_a
      # Skip previously generated Auto3D output groups when scanning the whole model.
      unless use_selection
        roots = roots.reject { |e| e.is_a?(Sketchup::Group) && e.get_attribute('Auto3DVN', 'generated') }
      end

      stats = Hash.new { |h, k| h[k] = { edges: 0, faces: 0, z_min: nil, z_max: nil } }
      collect_stats(roots, Geom::Transformation.new, UNTAGGED_KEY, stats)

      layers = stats.map do |layer_name, info|
        role = guess_role(layer_name)
        defaults = ROLE_DEFAULTS[role]
        {
          id: layer_name,
          label: layer_name == UNTAGGED_KEY ? UNTAGGED_LABEL : layer_name,
          edges: info[:edges],
          faces: info[:faces],
          enabled: role != 'ignore',
          role: role,
          height_mm: defaults[:height_mm],
          z0_mm: defaults[:z0_mm],
          thickness_mm: defaults[:thickness_mm],
          has_z_offset: info[:z_min] && info[:z_max] && (info[:z_max] - info[:z_min]).abs > 0.05
        }
      end

      # Sort: enabled first, then descending edge count.
      layers.sort_by! { |item| [item[:enabled] ? 0 : 1, -item[:edges], item[:label]] }

      total_edges = layers.sum { |l| l[:edges] }
      total_faces = layers.sum { |l| l[:faces] }

      {
        ok: true,
        scope_used: use_selection ? 'selection' : 'model',
        selection_count: model.selection.length,
        model_title: model.title.empty? ? 'Bản vẽ chưa đặt tên' : model.title,
        unit_label: unit_name(model),
        total_edges: total_edges,
        total_faces: total_faces,
        layers: layers
      }
    end

    # Collect raw world-space edge segments grouped by effective tag name.
    def self.extract_segments_by_layer(roots)
      by_layer = Hash.new { |h, k| h[k] = [] }
      collect_segments(roots, Geom::Transformation.new, UNTAGGED_KEY, by_layer)
      by_layer
    end

    def self.collect_stats(entities, tr, inherited_layer, stats)
      entities.each do |ent|
        next unless ent.valid?

        eff_layer = effective_layer(ent, inherited_layer)
        case ent
        when Sketchup::Edge
          p1 = ent.start.position.transform(tr)
          p2 = ent.end.position.transform(tr)
          info = stats[eff_layer]
          info[:edges] += 1
          z_lo = [p1.z, p2.z].min.to_mm
          z_hi = [p1.z, p2.z].max.to_mm
          info[:z_min] = info[:z_min] ? [info[:z_min], z_lo].min : z_lo
          info[:z_max] = info[:z_max] ? [info[:z_max], z_hi].max : z_hi
        when Sketchup::Face
          stats[eff_layer][:faces] += 1
        when Sketchup::Group
          collect_stats(ent.entities, tr * ent.transformation, eff_layer, stats)
        when Sketchup::ComponentInstance
          collect_stats(ent.definition.entities, tr * ent.transformation, eff_layer, stats)
        end
      end
    end

    def self.collect_segments(entities, tr, inherited_layer, by_layer)
      entities.each do |ent|
        next unless ent.valid?

        eff_layer = effective_layer(ent, inherited_layer)
        case ent
        when Sketchup::Edge
          p1 = ent.start.position.transform(tr)
          p2 = ent.end.position.transform(tr)
          by_layer[eff_layer] << [p1, p2]
        when Sketchup::Group
          collect_segments(ent.entities, tr * ent.transformation, eff_layer, by_layer)
        when Sketchup::ComponentInstance
          collect_segments(ent.definition.entities, tr * ent.transformation, eff_layer, by_layer)
        end
      end
    end

    def self.effective_layer(ent, inherited_layer)
      name = ent.layer ? ent.layer.name : UNTAGGED_KEY
      name == UNTAGGED_KEY ? inherited_layer : name
    end

    def self.unit_name(model)
      unit = model.options['UnitsOptions']['LengthUnit']
      case unit
      when Length::Millimeter then 'mm'
      when Length::Centimeter then 'cm'
      when Length::Meter then 'm'
      when Length::Feet then 'ft'
      else 'inch'
      end
    rescue StandardError
      'mm'
    end

    def self.empty_result(message)
      {
        ok: false,
        error: message,
        scope_used: 'selection',
        selection_count: 0,
        model_title: '',
        unit_label: 'mm',
        total_edges: 0,
        total_faces: 0,
        layers: []
      }
    end
  end
end
