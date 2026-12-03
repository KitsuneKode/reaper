{
  description = "Reaper Studio — Native Linux screen recorder, screenshot annotator, and GPU studio for Wayland/Hyprland";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs = { self, nixpkgs, flake-utils }:
    flake-utils.lib.eachSystem [ "x86_64-linux" "aarch64-linux" ] (system:
      let
        pkgs = import nixpkgs { inherit system; };
        mkCore = pkgs.lib.makeOverridable ({ prebuiltDist ? null }:
          let
            studioDist =
              if prebuiltDist != null then
                prebuiltDist
              else
                pkgs.stdenv.mkDerivation {
                  pname = "reaper-studio-dist";
                  version = "0.0.4-alpha.1";
                  src = ./.;
                  buildPhase = ''
                    if [ -d dist ] && [ -f dist/index.html ]; then
                      cp -r dist $out
                    else
                      echo "reaper-studio-dist: prebuilt dist/index.html required in pure Nix builds (run 'bun run build' first or override with prebuiltDist)" >&2
                      exit 1
                    fi
                  '';
                  installPhase = "true";
                };
          in
          pkgs.rustPlatform.buildRustPackage {
            pname = "reaper-studio-core";
            version = "0.0.4-alpha.1";
            src = ./.;
            cargoLock.lockFile = ./Cargo.lock;
            cargoBuildFlags = [
              "-p" "reaper-bridge"
              "-p" "reaper-overlay"
              "-p" "reaper-render"
              "-p" "reaper-mcp"
            ];
            nativeBuildInputs = with pkgs; [ pkg-config makeWrapper ];
            buildInputs = with pkgs; [
              gtk4
              gtk4-layer-shell
              cairo
              pango
              gdk-pixbuf
              glib
              wayland
              vulkan-loader
            ];
            postInstall = ''
              install -Dm755 bin/reaper $out/bin/reaper-studio
              if [ -x bin/reaper-iphone-cam ]; then
                install -Dm755 bin/reaper-iphone-cam $out/bin/reaper-iphone-cam
              fi
              install -Dm644 public/favicon.svg $out/share/icons/hicolor/scalable/apps/io.github.kitsunekode.Reaper.svg
              install -Dm644 packaging/reaper.desktop $out/share/applications/io.github.kitsunekode.Reaper.desktop
              install -dm755 $out/share/reaper/dist
              cp -r ${studioDist}/. $out/share/reaper/dist/
              install -dm755 $out/share/reaper/adapters
              cp -r adapters/. $out/share/reaper/adapters/
              if [ -d assets/fonts ]; then
                install -dm755 $out/share/fonts/reaper
                install -m644 assets/fonts/*.ttf $out/share/fonts/reaper/
              fi
              if [ -d electron ]; then
                install -dm755 $out/lib/reaper-studio
                cp -r electron/. $out/lib/reaper-studio/
              fi
              wrapProgram $out/bin/reaper-studio \
                --set-default REAPER_DIST_DIR "$out/share/reaper/dist" \
                --prefix PATH : "$out/bin:${pkgs.lib.makeBinPath (with pkgs; [
                  ffmpeg-full
                  gpu-screen-recorder
                  pipewire
                  wl-clipboard
                  tesseract
                  curl
                  xdg-utils
                  grim
                  slurp
                ])}"
            '';
            meta = with pkgs.lib; {
              description = "Native Liquid Glass screen recorder, screenshot annotator, and GPU studio for Wayland/Hyprland";
              license = licenses.mit;
              platforms = platforms.linux;
              mainProgram = "reaper-studio";
            };
          });
      in
      {
        packages.core = mkCore { };

        packages.default = self.packages.${system}.core;

        devShells.default = pkgs.mkShell {
          nativeBuildInputs = with pkgs; [
            cargo
            rustc
            rustfmt
            clippy
            pkg-config
            bun
            shellcheck
            electron
          ];
          buildInputs = with pkgs; [
            gtk4
            gtk4-layer-shell
            cairo
            pango
            gdk-pixbuf
            glib
            wayland
            vulkan-loader
            ffmpeg-full
          ];
        };
      }
    ) // {
      homeManagerModules.default = { config, lib, pkgs, ... }:
        let
          cfg = config.programs.reaper-studio;
          pkg = cfg.package;
        in
        {
          options.programs.reaper-studio = {
            enable = lib.mkEnableOption "Reaper Studio screen recorder & GPU studio";
            package = lib.mkOption {
              type = lib.types.package;
              default = self.packages.${pkgs.system}.default;
              description = "Reaper Studio package to install.";
            };
            enableBridgeService = lib.mkOption {
              type = lib.types.bool;
              default = true;
              description = "Enable the reaper-bridge systemd user service.";
            };
          };
          config = lib.mkIf cfg.enable {
            home.packages = [ pkg ];
            systemd.user.services.reaper-bridge = lib.mkIf cfg.enableBridgeService {
              Unit = {
                Description = "Reaper capture and WYSIWYG export bridge";
                PartOf = [ "graphical-session.target" ];
                After = [ "graphical-session.target" "pipewire.service" "wireplumber.service" ];
              };
              Service = {
                Type = "simple";
                ExecStart = "${pkg}/bin/reaper-studio bridge-fg";
                Restart = "on-failure";
                RestartSec = 1;
                KillSignal = "SIGINT";
                TimeoutStopSec = 15;
                UMask = "0077";
                Environment = [ "REAPER_IDLE_EXIT_SECS=600" ];
              };
              Install.WantedBy = [ "graphical-session.target" ];
            };
          };
        };
    };
}
