# Homebrew formula for the `sisaas` CLI. Installs the npm tarball.
#
# PLACEHOLDER: `url` (version) and `sha256` below are not real until a release fills them in:
# see packaging/README.md. Do not copy this file into a tap as it is.
class Sisaas < Formula
  desc "An idea goes in. A production-ready product comes out (SiSaaS command line)"
  homepage "https://github.com/100FOUNTS/SiSaaS"
  # PLACEHOLDER version: 0.0.0 is replaced by the version published to npm.
  url "https://registry.npmjs.org/sisaas/-/sisaas-0.0.0.tgz"
  # PLACEHOLDER sha256: replaced by the checksum of that tarball.
  sha256 "0000000000000000000000000000000000000000000000000000000000000000"
  license "MIT"

  depends_on "node"

  def install
    system "npm", "install", *std_npm_args
    bin.install_symlink libexec.glob("bin/*")
  end

  test do
    assert_match "Usage", shell_output("#{bin}/sisaas --help")
  end
end
