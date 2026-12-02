# frozen_string_literal: true

module Auto3DVN
  module Builder
    MIN_EDGE_INCH = 0.002 # ~0.05 mm

    ROLE_GROUP_PREFIX = {
      'wall' => 'Tuong_3D',
      'wall_line' => 'TuongDon_3D',
      'column' => 'Cot_3D',
      'floor' => 'San_3D',
      'door' => 'CuaDi_3D',
      'window' => 'CuaSo_3D',
      'custom' => 'Khoi_3D'
    }.freeze

    ROLE_COLORS = {
      'wall' => [226, 222, 214, 1.0],
      'wall_line' => [216, 210, 200, 1.0],
      'column' => [186, 178, 168, 1.0],
      'floor' => [202, 198, 190, 1.0],
      'door' => [172, 134, 96, 1.0],
      'window' => [132, 174, 198, 0.45],
      'custom' => [196, 196, 196, 1.0]
    }.freeze

    # Main entry point: builds 3D geometry inside one undoable SketchUp operation.
    def self.build(model, config)
      return { ok: false, error: 'Chưa mở file SketchUp nào.' } unless model

      scope = config['scope'] || 'auto'
      layers_cfg = Array(config['layers']).select { |l| l['enabled'] && l['role'] != 'ignore' }
      if layers_cfg.empty?
        return { ok: false, error: 'Chưa chọn Tag nào để dựng 3D. Hãy tích chọn ít nhất một Tag trong bảng.' }
      end

      use_selection =
        case scope
        when 'selection' then true
        when 'model' then false
        else !model.selection.empty?
        end

      roots = use_selection ? model.selection.to_a : model.active_entities.to_a
      unless use_selection
        roots = roots.reject { |e| e.is_a?(Sketchup::Group) && e.get_attribute('Auto3DVN', 'generated') }
      end

      if roots.empty?
        return { ok: false, error: 'Không có nét vẽ 2D nào trong vùng quét. Hãy chọn bản vẽ 2D hoặc nhập file DWG/DXF.' }
      end

      segments_by_layer = Scanner.extract_segments_by_layer(roots)
      options = config['options'] || {}
      flatten_z = options.fetch('flatten_z', true)
      close_gaps = options.fetch('close_gaps', true)
      gap_tol_mm = [[options.fetch('gap_tol_mm', 2.0).to_f, 0.0].max, 50.0].min
      filter_wall_voids = options.fetch('filter_wall_voids', true)
      orient_faces = options.fetch('orient_faces', true)
      color_by_role = options.fetch('color_by_role', false)
      default_wall_t = [options.fetch('default_wall_thickness_mm', 110.0).to_f, 10.0].max

      summary = {
        ok: true,
        groups_created: 0,
        faces_found: 0,
        solids_extruded: 0,
        gaps_closed: 0,
        open_endpoints_left: 0,
        warnings: []
      }

      model.start_operation('Dựng 3D từ 2D (Auto3D VN)', true)
      begin
        root_group = model.active_entities.add_group
        root_group.name = next_group_name(model.active_entities, 'Auto3D_KetQua')
        root_group.set_attribute('Auto3DVN', 'generated', true)

        layers_cfg.each do |lcfg|
          layer_id = lcfg['id'].to_s
          role = lcfg['role'].to_s
          height_mm = lcfg['height_mm'].to_f
          z0_mm = lcfg['z0_mm'].to_f
          thickness_mm = lcfg['thickness_mm'].to_f
          thickness_mm = default_wall_t if role == 'wall_line' && thickness_mm <= 0.0

          segs = segments_by_layer[layer_id]
          next if segs.nil? || segs.empty?

          if height_mm.abs < 0.1
            summary[:warnings] << "Tag \"#{lcfg['label']}\" có chiều cao = 0 mm nên đã bỏ qua."
            next
          end

          sub = root_group.entities.add_group
          prefix = ROLE_GROUP_PREFIX[role] || 'Khoi_3D'
          safe_tag = layer_id == Scanner::UNTAGGED_KEY ? 'Untagged' : layer_id
          sub.name = "#{prefix}_#{safe_tag}"

          tag_3d = ensure_tag(model, "3D_#{prefix}")
          sub.layer = tag_3d if tag_3d

          layer_result =
            if role == 'wall_line'
              build_centerline_walls(sub.entities, segs, flatten_z, thickness_mm, height_mm, z0_mm)
            else
              build_closed_extrusions(
                sub.entities,
                segs,
                flatten_z: flatten_z,
                close_gaps: close_gaps,
                gap_tol_mm: gap_tol_mm,
                height_mm: height_mm,
                z0_mm: z0_mm,
                filter_voids: filter_wall_voids && role == 'wall'
              )
            end

          summary[:faces_found] += layer_result[:faces_found]
          summary[:solids_extruded] += layer_result[:extruded]
          summary[:gaps_closed] += layer_result[:gaps_closed]
          summary[:open_endpoints_left] += layer_result[:open_endpoints]

          if layer_result[:extruded] == 0
            sub.erase!
            summary[:warnings] << "Tag \"#{lcfg['label']}\": không tạo được mặt kín từ #{segs.length} nét (còn #{layer_result[:open_endpoints]} đầu hở)."
          else
            orient_group_faces(sub.entities) if orient_faces
            apply_role_material(model, sub, role) if color_by_role
            summary[:groups_created] += 1
          end
        end

        if summary[:groups_created] == 0
          root_group.erase!
          model.abort_operation
          return {
            ok: false,
            error: build_no_faces_error(summary),
            warnings: summary[:warnings]
          }
        end

        model.selection.clear
        model.selection.add(root_group)
        model.commit_operation
        summary[:group_name] = root_group.name
        summary
      rescue StandardError => e
        model.abort_operation
        {
          ok: false,
          error: "Lỗi khi dựng khối 3D: #{e.message}"
        }
      end
    end

    # Build 3D extrusions from closed 2D CAD linework (double-line walls, columns, floors, openings).
    def self.build_closed_extrusions(entities, segments, flatten_z:, close_gaps:, gap_tol_mm:, height_mm:, z0_mm:, filter_voids:)
      add_2d_segments(entities, segments, flatten_z)

      gaps_closed = 0
      if close_gaps && gap_tol_mm > 0.0
        gaps_closed = snap_open_endpoints(entities, gap_tol_mm.mm)
      end

      # Generate faces from all closed edge loops.
      entities.grep(Sketchup::Edge).each do |edge|
        next unless edge.valid?

        edge.find_faces
      end

      all_faces = entities.grep(Sketchup::Face).select(&:valid?)
      open_endpoints = count_open_endpoints(entities)

      if all_faces.empty?
        return { faces_found: 0, extruded: 0, gaps_closed: gaps_closed, open_endpoints: open_endpoints }
      end

      faces_to_extrude = filter_voids ? filter_odd_nesting_faces(all_faces) : all_faces
      # Erase skipped room-void faces so extruding walls leaves clean open rooms.
      if filter_voids
        skipped = all_faces - faces_to_extrude
        skipped.each { |f| f.erase! if f.valid? }
      end

      extruded = 0
      dist = height_mm.mm
      faces_to_extrude.each do |face|
        next unless face.valid?

        if dist >= 0
          face.reverse! if face.normal.z < 0
          # Use copy=true so adjacent coplanar faces keep clean closed bottom caps.
          face.pushpull(dist, true)
        else
          face.reverse! if face.normal.z > 0
          face.pushpull(dist.abs, true)
        end
        extruded += 1
      rescue StandardError
        next
      end

      # Remove stray loose 2D edges that do not belong to any face.
      entities.grep(Sketchup::Edge).each do |edge|
        edge.erase! if edge.valid? && edge.faces.empty?
      end

      if z0_mm.abs > 0.01
        tr_z = Geom::Transformation.translation(Geom::Vector3d.new(0, 0, z0_mm.mm))
        entities.transform_entities(tr_z, entities.to_a)
      end

      {
        faces_found: all_faces.length,
        extruded: extruded,
        gaps_closed: gaps_closed,
        open_endpoints: open_endpoints
      }
    end

    # Build thick walls directly from single-line (centerline) 2D edges.
    def self.build_centerline_walls(entities, segments, flatten_z, thickness_mm, height_mm, z0_mm)
      half_t = (thickness_mm / 2.0).mm
      dist = height_mm.mm
      z_base = z0_mm.mm

      # Count endpoint valence so shared corners extend by half_t to close L/T joints cleanly.
      endpoint_counts = Hash.new(0)
      clean_segs = []
      segments.each do |p1, p2|
        a = flatten_z ? Geom::Point3d.new(p1.x, p1.y, 0.0) : p1.clone
        b = flatten_z ? Geom::Point3d.new(p2.x, p2.y, 0.0) : p2.clone
        next if a.distance(b) < MIN_EDGE_INCH

        clean_segs << [a, b]
        endpoint_counts[pt_key(a)] += 1
        endpoint_counts[pt_key(b)] += 1
      end

      extruded = 0
      clean_segs.each do |a, b|
        vec = b - a
        vec.z = 0
        next if vec.length < MIN_EDGE_INCH

        dir = vec.normalize
        perp = Geom::Vector3d.new(-dir.y * half_t, dir.x * half_t, 0.0)
        ext_a = endpoint_counts[pt_key(a)] > 1 ? Geom::Vector3d.new(dir.x * half_t, dir.y * half_t, 0.0) : Geom::Vector3d.new(0, 0, 0)
        ext_b = endpoint_counts[pt_key(b)] > 1 ? Geom::Vector3d.new(dir.x * half_t, dir.y * half_t, 0.0) : Geom::Vector3d.new(0, 0, 0)

        sa = a - ext_a
        sb = b + ext_b

        pts = [
          Geom::Point3d.new(sa.x + perp.x, sa.y + perp.y, z_base),
          Geom::Point3d.new(sb.x + perp.x, sb.y + perp.y, z_base),
          Geom::Point3d.new(sb.x - perp.x, sb.y - perp.y, z_base),
          Geom::Point3d.new(sa.x - perp.x, sa.y - perp.y, z_base)
        ]

        wall_grp = entities.add_group
        face = wall_grp.entities.add_face(pts)
        next unless face && face.valid?

        face.reverse! if face.normal.z < 0
        face.pushpull(dist)
        extruded += 1
      rescue StandardError
        next
      end

      { faces_found: extruded, extruded: extruded, gaps_closed: 0, open_endpoints: 0 }
    end

    def self.add_2d_segments(entities, segments, flatten_z)
      segments.each do |p1, p2|
        a = flatten_z ? Geom::Point3d.new(p1.x, p1.y, 0.0) : p1.clone
        b = flatten_z ? Geom::Point3d.new(p2.x, p2.y, 0.0) : p2.clone
        next if a.distance(b) < MIN_EDGE_INCH

        entities.add_line(a, b)
      rescue StandardError
        next
      end
    end

    # Snap degree-1 open endpoints to nearby vertices within tolerance using a 2D spatial grid.
    def self.snap_open_endpoints(entities, tol_inch)
      edges = entities.grep(Sketchup::Edge).select(&:valid?)
      return 0 if edges.empty?

      vertices = {}
      edges.each do |e|
        vertices[e.start] = true
        vertices[e.end] = true
      end

      all_verts = vertices.keys
      open_verts = all_verts.select { |v| v.edges.length == 1 }
      return 0 if open_verts.empty?

      cell = [tol_inch, 0.01].max
      grid = Hash.new { |h, k| h[k] = [] }
      all_verts.each do |v|
        pos = v.position
        gx = (pos.x / cell).floor
        gy = (pos.y / cell).floor
        grid[[gx, gy]] << v
      end

      closed = 0
      bridged = {}

      open_verts.each do |v|
        next unless v.valid? && v.edges.length == 1

        pos = v.position
        gx = (pos.x / cell).floor
        gy = (pos.y / cell).floor

        best_target = nil
        best_dist = tol_inch

        (-1..1).each do |dx|
          (-1..1).each do |dy|
            candidates = grid[[gx + dx, gy + dy]]
            next unless candidates

            candidates.each do |cand|
              next if cand == v || !cand.valid?

              d = pos.distance(cand.position)
              next if d < MIN_EDGE_INCH || d > best_dist

              # Prefer snapping open-to-open slightly when distances tie.
              best_dist = d
              best_target = cand
            end
          end
        end

        next unless best_target

        pair_key = [v.object_id, best_target.object_id].sort
        next if bridged[pair_key]

        begin
          entities.add_line(pos, best_target.position)
          bridged[pair_key] = true
          closed += 1
        rescue StandardError
          next
        end
      end

      closed
    end

    # Even-odd nesting test: keeps wall strips (depth 0, 2, ...) and drops enclosed room voids (depth 1, 3, ...).
    def self.filter_odd_nesting_faces(faces)
      return faces if faces.length <= 1

      # Precompute outer loop 2D polygons and bounds for fast rejection.
      meta = faces.map do |f|
        pts = f.outer_loop.vertices.map(&:position)
        bb = f.bounds
        {
          face: f,
          outer_pts: pts,
          min_x: bb.min.x,
          max_x: bb.max.x,
          min_y: bb.min.y,
          max_y: bb.max.y,
          sample_pt: interior_point_of_face(f)
        }
      end

      kept = []
      meta.each_with_index do |item, idx|
        pt = item[:sample_pt]
        unless pt
          kept << item[:face]
          next
        end

        depth = 0
        meta.each_with_index do |other, j|
          next if idx == j
          next if pt.x < other[:min_x] || pt.x > other[:max_x] || pt.y < other[:min_y] || pt.y > other[:max_y]

          if Geom.point_in_polygon_2D(pt, other[:outer_pts], false)
            depth += 1
          end
        end

        kept << item[:face] if depth.even?
      end

      kept.empty? ? faces : kept
    end

    def self.interior_point_of_face(face)
      mesh = face.mesh(0)
      return nil if mesh.count_polygons == 0

      tri = mesh.polygon_points_at(1)
      return nil unless tri && tri.length >= 3

      Geom::Point3d.new(
        (tri[0].x + tri[1].x + tri[2].x) / 3.0,
        (tri[0].y + tri[1].y + tri[2].y) / 3.0,
        (tri[0].z + tri[1].z + tri[2].z) / 3.0
      )
    rescue StandardError
      nil
    end

    def self.count_open_endpoints(entities)
      seen = {}
      entities.grep(Sketchup::Edge).each do |e|
        next unless e.valid?

        seen[e.start] = true if e.start.edges.length == 1
        seen[e.end] = true if e.end.edges.length == 1
      end
      seen.length
    end

    def self.orient_group_faces(entities)
      # Ensure top horizontal faces point up and bottom horizontal faces point down.
      faces = entities.grep(Sketchup::Face).select(&:valid?)
      return if faces.empty?

      z_vals = faces.map { |f| f.bounds.center.z }
      z_mid = (z_vals.min + z_vals.max) / 2.0
      faces.each do |f|
        next unless f.valid?

        if f.normal.z.abs > 0.99
          center_z = f.bounds.center.z
          should_point_up = center_z >= z_mid
          f.reverse! if should_point_up && f.normal.z < 0
          f.reverse! if !should_point_up && f.normal.z > 0
        end
      end
    end

    def self.apply_role_material(model, group, role)
      rgba = ROLE_COLORS[role]
      return unless rgba

      mat_name = "Auto3D_#{role}"
      mat = model.materials[mat_name] || model.materials.add(mat_name)
      mat.color = Sketchup::Color.new(rgba[0], rgba[1], rgba[2])
      mat.alpha = rgba[3] if rgba[3] < 1.0
      group.material = mat
    end

    def self.ensure_tag(model, name)
      model.layers[name] || model.layers.add(name)
    rescue StandardError
      nil
    end

    def self.next_group_name(entities, base)
      existing = entities.grep(Sketchup::Group).map(&:name)
      return base unless existing.include?(base)

      i = 2
      i += 1 while existing.include?("#{base}_#{i}")
      "#{base}_#{i}"
    end

    def self.pt_key(pt)
      [(pt.x * 1000).round, (pt.y * 1000).round]
    end

    def self.build_no_faces_error(summary)
      if summary[:open_endpoints_left] > 0
        "Không tạo được khối 3D nào vì nét 2D còn #{summary[:open_endpoints_left]} đầu hở. Hãy tăng dung sai nối khe hở trong Tùy chọn hoặc chuyển sang vai trò \"Tường nét đơn\"."
      else
        'Không tạo được khối 3D nào từ các Tag đã chọn. Kiểm tra lại chiều cao (> 0 mm) và vùng chọn 2D.'
      end
    end

    # Build 3D walls from vectorized 2D polygons extracted from an image or PDF floorplan.
    def self.build_from_polygons(model, config)
      return { ok: false, error: 'Chưa mở file SketchUp nào.' } unless model

      polygons = Array(config['polygons'])
      if polygons.empty?
        return {
          ok: false,
          error: 'Không có vùng tường nào được nhận diện từ ảnh/PDF. Hãy điều chỉnh thanh Độ đậm nét tường hoặc giảm Khử nét mảnh.'
        }
      end

      height_mm = config.fetch('height_mm', 3200.0).to_f
      z0_mm = config.fetch('z0_mm', 0.0).to_f
      if height_mm.abs < 0.1
        return { ok: false, error: 'Chiều cao dựng phải khác 0 mm.' }
      end

      place_ref = config.fetch('place_reference_image', true)
      image_path = config['image_path'].to_s
      image_width_mm = config.fetch('image_width_mm', 0.0).to_f
      orient_faces = config.fetch('orient_faces', true)
      color_by_role = config.fetch('color_by_role', false)

      model.start_operation('Dựng 3D từ Ảnh / PDF (Auto3D VN)', true)
      begin
        root_group = model.active_entities.add_group
        root_group.name = next_group_name(model.active_entities, 'Auto3D_TuAnh')
        root_group.set_attribute('Auto3DVN', 'generated', true)

        ref_placed = false
        if place_ref && !image_path.empty? && File.exist?(image_path) && image_width_mm > 1.0
          ref_group = root_group.entities.add_group
          ref_group.name = 'Nen_BanVe_2D'
          ref_tag = ensure_tag(model, '2D_Nen_BanVe')
          ref_group.layer = ref_tag if ref_tag
          origin = Geom::Point3d.new(0, 0, (z0_mm - 2.0).mm)
          img = ref_group.entities.add_image(image_path, origin, image_width_mm.mm)
          ref_placed = !img.nil?
        end

        wall_group = root_group.entities.add_group
        wall_group.name = 'Tuong_TuAnh_3D'
        wall_tag = ensure_tag(model, '3D_Tuong_TuAnh')
        wall_group.layer = wall_tag if wall_tag

        extruded = 0
        skipped = 0
        dist = height_mm.mm

        polygons.each do |poly|
          outer_pts = parse_mm_points(poly['outer'])
          if outer_pts.length < 3
            skipped += 1
            next
          end

          # Build each polygon inside its own temporary sub-context to avoid overlapping-edge conflicts.
          part = wall_group.entities.add_group
          outer_face = add_clean_face(part.entities, outer_pts)
          unless outer_face && outer_face.valid?
            part.erase!
            skipped += 1
            next
          end

          holes = Array(poly['holes'])
          hole_centers = []
          holes.each do |h_raw|
            h_pts = parse_mm_points(h_raw)
            next if h_pts.length < 3

            h_face = add_clean_face(part.entities, h_pts)
            if h_face && h_face.valid?
              center = interior_point_of_face(h_face)
              hole_centers << [h_pts, center] if center
            end
          end

          # Erase faces that lie inside any hole loop so enclosed rooms stay open.
          unless hole_centers.empty?
            part.entities.grep(Sketchup::Face).select(&:valid?).each do |f|
              pt = interior_point_of_face(f)
              next unless pt

              is_hole = hole_centers.any? do |h_pts, _|
                Geom.point_in_polygon_2D(pt, h_pts, false)
              end
              f.erase! if is_hole && f.valid?
            end
          end

          part_faces = part.entities.grep(Sketchup::Face).select(&:valid?)
          if part_faces.empty?
            part.erase!
            skipped += 1
            next
          end

          part_extruded = 0
          part_faces.each do |face|
            next unless face.valid?

            if dist >= 0
              face.reverse! if face.normal.z < 0
              face.pushpull(dist, true)
            else
              face.reverse! if face.normal.z > 0
              face.pushpull(dist.abs, true)
            end
            part_extruded += 1
          rescue StandardError
            next
          end

          if part_extruded == 0
            part.erase!
            skipped += 1
          else
            orient_group_faces(part.entities) if orient_faces
            if z0_mm.abs > 0.01
              tr_z = Geom::Transformation.translation(Geom::Vector3d.new(0, 0, z0_mm.mm))
              part.entities.transform_entities(tr_z, part.entities.to_a)
            end
            part.explode
            extruded += part_extruded
          end
        end

        if extruded == 0
          root_group.erase!
          model.abort_operation
          return {
            ok: false,
            error: 'Không dựng được khối 3D hợp lệ nào từ các đường bao ảnh/PDF. Hãy thử tăng ngưỡng Độ đậm hoặc giảm Khử nét mảnh.'
          }
        end

        apply_role_material(model, wall_group, 'wall') if color_by_role
        model.selection.clear
        model.selection.add(root_group)
        model.active_view.zoom(root_group)
        model.commit_operation

        warnings = []
        warnings << "Bỏ qua #{skipped} vùng nhiễu quá nhỏ hoặc tự cắt." if skipped > 0

        {
          ok: true,
          group_name: root_group.name,
          groups_created: ref_placed ? 2 : 1,
          solids_extruded: extruded,
          gaps_closed: 0,
          ref_placed: ref_placed,
          warnings: warnings
        }
      rescue StandardError => e
        model.abort_operation
        { ok: false, error: "Lỗi khi dựng 3D từ ảnh/PDF: #{e.message}" }
      end
    end

    def self.parse_mm_points(raw_pts)
      pts = []
      Array(raw_pts).each do |pair|
        next unless pair.is_a?(Array) && pair.length >= 2

        pt = Geom::Point3d.new(pair[0].to_f.mm, pair[1].to_f.mm, 0.0)
        next if !pts.empty? && pts.last.distance(pt) < MIN_EDGE_INCH

        pts << pt
      end
      pts.pop if pts.length > 1 && pts.first.distance(pts.last) < MIN_EDGE_INCH
      pts
    end

    def self.add_clean_face(entities, pts)
      return nil if pts.length < 3

      face =
        begin
          entities.add_face(pts)
        rescue StandardError
          nil
        end
      return face if face && face.valid?

      # Fallback for complex or self-touching floorplan loops: draw edges and let SketchUp split & face them.
      pts.each_with_index do |p1, i|
        p2 = pts[(i + 1) % pts.length]
        next if p1.distance(p2) < MIN_EDGE_INCH

        begin
          entities.add_line(p1, p2)
        rescue StandardError
          next
        end
      end
      entities.grep(Sketchup::Edge).each do |e|
        e.find_faces if e.valid?
      end
      entities.grep(Sketchup::Face).find(&:valid?)
    rescue StandardError
      nil
    end
  end
end
