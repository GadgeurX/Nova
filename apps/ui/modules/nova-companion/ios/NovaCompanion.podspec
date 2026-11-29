require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name = 'NovaCompanion'
  s.version = package['version']
  s.summary = package['description']
  s.description = s.summary
  s.homepage = 'https://happier.dev'
  s.license = { :type => 'MIT' }
  s.authors = { 'Nova' => 'nova@localhost' }
  s.platforms = { :ios => '15.1' }
  s.swift_version = '5.9'
  s.source = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVKit', 'AVFoundation'
  s.weak_frameworks = 'ActivityKit'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.swift'
end
